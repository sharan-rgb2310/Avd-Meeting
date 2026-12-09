import { createClient } from "@supabase/supabase-js";
import {
  getManagedEmailPermissionError,
  EmailChangeError,
  isValidEmailAddress,
  prepareEmailChange,
  requestEmailChange,
} from "./emailChange.js";

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

class RequestError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
class AuthorizationError extends Error {}

const jsonResponse = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const getErrorMessage = (error: unknown) => {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return "The account operation failed.";
};

const requiredText = (value: unknown, label: string, maxLength: number) => {
  if (typeof value !== "string" || !value.trim()) throw new RequestError(`${label} is required.`);
  const text = value.trim();
  if (text.length > maxLength) throw new RequestError(`${label} must be ${maxLength} characters or fewer.`);
  return text;
};

const optionalText = (value: unknown, label: string, maxLength: number) => {
  if (value == null || value === "") return null;
  if (typeof value !== "string") throw new RequestError(`${label} must be text.`);
  const text = value.trim();
  if (text.length > maxLength) throw new RequestError(`${label} must be ${maxLength} characters or fewer.`);
  return text || null;
};

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]!));

const requestVerifiedEmailChange = async (
  admin: ReturnType<typeof createClient>,
  currentUser: { email?: string | null; new_email?: string | null },
  requestedEmail: string | undefined,
  userId: string,
) => {
  const plan = prepareEmailChange({ currentUser, requestedEmail });
  if (!plan || plan.status === "pending_verification") return plan;

  const escapedEmailPattern = plan.email.replace(/[\\%_]/g, "\\$&");
  const { data: duplicateProfile, error: duplicateProfileError } = await admin
    .from("profiles")
    .select("id")
    .ilike("email", escapedEmailPattern)
    .neq("id", userId)
    .maybeSingle();
  if (duplicateProfileError) {
    console.error("Could not validate profile email uniqueness:", duplicateProfileError);
    throw new RequestError("Email availability could not be checked. Please try again.", 503);
  }
  if (duplicateProfile) {
    throw new EmailChangeError("Another account already uses this email address.", 409);
  }

  const apiKey = Deno.env.get("BREVO_API_KEY");
  const sender = Deno.env.get("BREVO_SENDER_EMAIL");
  if (!apiKey || !sender) {
    throw new RequestError("Email verification is not configured. Contact your administrator.");
  }

  return await requestEmailChange({
    admin,
    currentEmail: currentUser.email || "",
    newEmail: plan.email,
    sendEmail: async ({
      recipient,
      type,
      actionLink,
      currentEmail,
      newEmail,
    }: {
      recipient: string;
      type: string;
      actionLink: string;
      currentEmail: string;
      newEmail: string;
    }) => {
      const currentAddressConfirmation = type === "email_change_current";
      const heading = currentAddressConfirmation
        ? "Confirm this email change"
        : "Verify your new email address";
      const body = currentAddressConfirmation
        ? `Confirm the request to change your AV Dynamics account email from ${escapeHtml(currentEmail)} to ${escapeHtml(newEmail)}.`
        : `Verify that you can receive email at ${escapeHtml(newEmail)} to finish changing your AV Dynamics account email.`;
      let response: Response;
      try {
        response = await fetch("https://api.brevo.com/v3/smtp/email", {
          method: "POST",
          headers: { "api-key": apiKey, "Content-Type": "application/json" },
          body: JSON.stringify({
            sender: { name: "AV Dynamics Meeting", email: sender },
            to: [{ email: recipient }],
            subject: heading,
            htmlContent: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto"><h2>${heading}</h2><p>${body}</p><p><a href="${escapeHtml(actionLink)}">Confirm email change</a></p><p>If you did not expect this request, you can ignore this email.</p></div>`,
          }),
        });
      } catch {
        throw new RequestError("A verification email could not be delivered. The email change remains unconfirmed.", 502);
      }
      if (response.status === 429) {
        throw new RequestError("Verification emails are being rate-limited. Please try again later.", 429);
      }
      if (!response.ok) {
        console.error("Email change verification delivery failed:", response.status);
        throw new RequestError("A verification email could not be delivered. The email change remains unconfirmed.", 502);
      }
      return true;
    },
  });
};

const validateRole = (value: unknown) => {
  if (typeof value !== "string") throw new RequestError("Enter a role.");
  const role = value.trim();
  const allowedRoles = ["Admin", "Manager", "Editor", "User", "Guest"];
  if (!allowedRoles.includes(role)) throw new RequestError("Choose Admin, Manager, Editor, User, or Guest.");
  return role;
};

const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

const canAssignRole = (isAdmin: boolean, isManager: boolean, role: string) =>
  isAdmin || role === "User" || (isManager && role === "Guest");

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  try {
    const authorization = request.headers.get("Authorization");
    if (!authorization) return jsonResponse({ error: "Sign in to manage your account." }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      throw new Error("The account service is not configured.");
    }

    const callerClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: authorization } },
    });
    const { data: callerData, error: callerError } = await callerClient.auth.getUser();
    if (callerError || !callerData.user) return jsonResponse({ error: "Your session is invalid. Please sign in again." }, 401);
    const caller = callerData.user;

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: callerProfile, error: callerProfileError } = await admin
      .from("profiles")
      .select("role, status, email")
      .eq("id", caller.id)
      .maybeSingle();
    if (callerProfileError) throw callerProfileError;
    if (!callerProfile || callerProfile.status !== "Activated") {
      throw new AuthorizationError("This account is blocked or unavailable.");
    }
    const callerIsAdmin = callerProfile.role === "Admin";
    const callerIsManager = callerProfile.role === "Manager";
    const callerIsEditor = callerProfile.role === "Editor";
    const callerCanManageUsers = callerIsAdmin || callerIsEditor || callerIsManager;

    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new RequestError("A valid account request is required.");
    }
    const payload = body as Record<string, unknown>;

    if (payload.action === "inviteUser") {
      if (!callerCanManageUsers) throw new AuthorizationError("Only an Admin, Editor, or Manager can invite workspace users.");
      const name = requiredText(payload.name, "Name", 120);
      const email = requiredText(payload.email, "Email", 254).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new RequestError("Enter a valid email address.");
      const requestedRole = payload.role == null ? "User" : validateRole(payload.role);
      if (!canAssignRole(callerIsAdmin, callerIsManager, requestedRole)) {
        throw new AuthorizationError(callerIsManager
          ? "Managers can assign only User or Guest roles."
          : "Editors can assign only User roles.");
      }
      const role = requestedRole;
      const department = optionalText(payload.department, "Department", 100);
      const title = optionalText(payload.title, "Designation", 120);
      const phone = optionalText(payload.phone, "Phone", 40);

      const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
        data: { name, role, department, title },
      });
      if (error) throw error;
      if (!data.user) throw new Error("Supabase did not create the invited account.");

      const { error: profileError } = await admin
        .from("profiles")
        .update({ name, role, status: "Invited", department, title, phone, updated_at: new Date().toISOString() })
        .eq("id", data.user.id);
      if (profileError) {
        const { error: cleanupError } = await admin.auth.admin.deleteUser(data.user.id);
        if (cleanupError) console.error("Could not clean up an invitation whose profile update failed:", cleanupError);
        throw profileError;
      }

      return jsonResponse({ ok: true, userId: data.user.id });
    }

    if (payload.action === "createUser") {
      if (!callerCanManageUsers) throw new AuthorizationError("Only an Admin, Editor, or Manager can create workspace users.");
      const name = requiredText(payload.name, "Name", 120);
      const email = requiredText(payload.email, "Email", 254).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new RequestError("Enter a valid email address.");
      if (typeof payload.password !== "string" || payload.password.length === 0) {
        throw new RequestError("A password is required.");
      }
      const requestedRole = payload.role == null ? "User" : validateRole(payload.role);
      if (!canAssignRole(callerIsAdmin, callerIsManager, requestedRole)) {
        throw new AuthorizationError(callerIsManager
          ? "Managers can assign only User or Guest roles."
          : "Editors can assign only User roles.");
      }
      const role = requestedRole;
      const department = optionalText(payload.department, "Department", 100);
      const title = optionalText(payload.title, "Designation", 120);
      const phone = optionalText(payload.phone, "Phone", 40);

      const { data, error } = await admin.auth.admin.createUser({
        email,
        password: payload.password,
        email_confirm: true,
        user_metadata: { name, role, department, title },
      });
      if (error) throw error;
      if (!data.user) throw new Error("Supabase did not create the account.");

      const { error: profileError } = await admin.from("profiles").upsert(
        {
          id: data.user.id,
          email,
          name,
          role,
          status: "Activated",
          department,
          title,
          phone,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" },
      );
      if (profileError) {
        const { error: profileCleanupError } = await admin.from("profiles").delete().eq("id", data.user.id);
        if (profileCleanupError) {
          console.error("Could not clean up the profile for an account whose creation failed:", profileCleanupError);
        }
        const { error: accountCleanupError } = await admin.auth.admin.deleteUser(data.user.id);
        if (accountCleanupError) {
          console.error("Could not clean up an Auth account whose profile creation failed:", accountCleanupError);
        }
        throw profileError;
      }

      return jsonResponse({ ok: true, userId: data.user.id });
    }

    if (payload.action === "updateSelf") {
      if (!callerCanManageUsers) {
        throw new AuthorizationError("Only an Admin, Editor, or Manager can edit profiles.");
      }
      const name = requiredText(payload.name, "Name", 120);
      const email = payload.email === undefined
        ? undefined
        : requiredText(payload.email, "Email", 254).toLowerCase();
      if (email && !isValidEmailAddress(email)) {
        throw new RequestError("Enter a valid email address.");
      }
      if (!callerIsAdmin && payload.role !== undefined) {
        throw new AuthorizationError(`${callerIsManager ? "Managers" : "Editors"} cannot change user roles.`);
      }
      const role = callerIsAdmin && payload.role !== undefined
        ? validateRole(payload.role)
        : callerProfile.role;
      const department = optionalText(payload.department, "Department", 100);
      const title = optionalText(payload.title, "Designation", 120);
      const phone = optionalText(payload.phone, "Phone", 40);

      if (callerProfile.email?.toLowerCase() !== caller.email?.toLowerCase()) {
        throw new Error("The Auth and profile email addresses could not be synchronized.");
      }
      const emailChange = await requestVerifiedEmailChange(admin, caller, email, caller.id);

      const { data, error } = await admin
        .from("profiles")
        .update({ name, role, department, title, phone, updated_at: new Date().toISOString() })
        .eq("id", caller.id)
        .select("id, email, name, role, status, department, title, phone, created_at")
        .single();
      if (error) {
        if (error.code === "23505") {
          throw new EmailChangeError("Another account already uses this email address.", 409);
        }
        console.error("Could not update the caller profile:", error);
        throw new RequestError("The profile could not be updated because of a database error. Please try again.", 500);
      }
      if (emailChange && data.email?.toLowerCase() !== caller.email?.toLowerCase()) {
        throw new Error("The Auth and profile email addresses could not be synchronized.");
      }
      return jsonResponse({ ok: true, profile: data, emailChange });
    }

    if (payload.action === "updateUser") {
      if (!callerCanManageUsers) throw new AuthorizationError("Only an Admin, Editor, or Manager can edit profiles.");
      if (!isUuid(payload.userId)) throw new RequestError("Choose a valid user account.");
      const targetId = payload.userId;
      if (targetId === caller.id) throw new RequestError("Use the self-service profile action to edit your own account.");
      if (!callerIsAdmin && payload.role !== undefined) {
        throw new AuthorizationError(`${callerIsManager ? "Managers" : "Editors"} cannot change user roles.`);
      }

      const { data: targetProfile, error: targetProfileError } = await admin
        .from("profiles")
        .select("id, email, role")
        .eq("id", targetId)
        .maybeSingle();
      if (targetProfileError) throw targetProfileError;
      if (!targetProfile) throw new RequestError("The selected account was not found.");
      if (!callerIsAdmin && targetProfile.role === "Admin") {
        const hasOtherChanges = ["name", "role", "department", "title", "phone"]
          .some((key) => payload[key] !== undefined);
        if (hasOtherChanges) {
          throw new AuthorizationError("Only the email address can be updated for Admin profiles.");
        }
      }

      const { data: targetData, error: targetError } = await admin.auth.admin.getUserById(targetId);
      if (targetError) throw targetError;
      if (!targetData.user) throw new RequestError("The selected account was not found.");

      const email = payload.email === undefined
        ? undefined
        : requiredText(payload.email, "Email", 254).toLowerCase();
      if (email && !isValidEmailAddress(email)) {
        throw new RequestError("Enter a valid email address.");
      }
      const managedEmailPermissionError = getManagedEmailPermissionError(
        callerIsAdmin,
        targetData.user.email,
        email,
      );
      if (managedEmailPermissionError) throw new AuthorizationError(managedEmailPermissionError);
      if (targetProfile.email?.toLowerCase() !== targetData.user.email?.toLowerCase()) {
        throw new Error("The Auth and profile email addresses could not be synchronized.");
      }
      const emailChange = await requestVerifiedEmailChange(admin, targetData.user, email, targetId);
      if (emailChange && targetData.user.email?.toLowerCase() !== targetProfile.email?.toLowerCase()) {
        throw new Error("The Auth and profile email addresses could not be synchronized.");
      }

      if (!callerIsAdmin && targetProfile.role === "Admin") {
        const { data, error } = await admin
          .from("profiles")
          .select("id, email, name, role, status, department, title, phone, created_at")
          .eq("id", targetId)
          .single();
        if (error) {
          console.error("Could not read the target profile after an update:", error);
          throw new RequestError("The profile could not be reloaded. Please refresh and try again.", 500);
        }
        return jsonResponse({ ok: true, profile: data, emailChange });
      }

      const name = requiredText(payload.name, "Name", 120);
      const role = callerIsAdmin && payload.role !== undefined
        ? validateRole(payload.role)
        : targetProfile.role;
      const department = optionalText(payload.department, "Department", 100);
      const title = optionalText(payload.title, "Designation", 120);
      const phone = optionalText(payload.phone, "Phone", 40);

      const { data, error } = await admin
        .from("profiles")
        .update({ name, role, department, title, phone, updated_at: new Date().toISOString() })
        .eq("id", targetId)
        .select("id, email, name, role, status, department, title, phone, created_at")
        .single();
      if (error) {
        if (error.code === "23505") {
          throw new EmailChangeError("Another account already uses this email address.", 409);
        }
        console.error("Could not update the target profile:", error);
        throw new RequestError("The profile could not be updated because of a database error. Please try again.", 500);
      }
      if (emailChange && data.email?.toLowerCase() !== targetData.user.email?.toLowerCase()) {
        throw new Error("The Auth and profile email addresses could not be synchronized.");
      }
      return jsonResponse({ ok: true, profile: data, emailChange });
    }

    if (payload.action === "blockUser" || payload.action === "unblockUser" || payload.action === "deleteUser") {
      if (!callerIsAdmin && !(callerIsManager && payload.action === "deleteUser")) {
        throw new AuthorizationError(
          payload.action === "deleteUser"
            ? "Only an Admin or Manager can delete other accounts."
            : "Only the workspace administrator can manage other accounts.",
        );
      }
      if (!isUuid(payload.userId)) throw new RequestError("Choose a valid user account.");
      const targetId = payload.userId;
      if (targetId === caller.id) throw new RequestError("You cannot block or delete your own account here.");

      const { data: targetProfile, error: targetProfileError } = await admin
        .from("profiles")
        .select("id, role, status")
        .eq("id", targetId)
        .maybeSingle();
      if (targetProfileError) throw targetProfileError;
      if (!targetProfile) throw new RequestError("The selected account was not found.");
      if (callerIsManager && targetProfile.role === "Admin") {
        throw new AuthorizationError("Managers cannot delete Admin accounts.");
      }
      const { data: targetData, error: targetError } = await admin.auth.admin.getUserById(targetId);
      if (targetError) throw targetError;
      if (!targetData.user) throw new RequestError("The selected account was not found.");

      if (payload.action === "deleteUser") {
        const wasAdmin = targetProfile.role === "Admin";
        if (wasAdmin) {
          const { error } = await admin
            .from("profiles")
            .update({ role: "User", updated_at: new Date().toISOString() })
            .eq("id", targetId);
          if (error) throw error;
        }
        const { error } = await admin.auth.admin.deleteUser(targetId);
        if (error) {
          if (wasAdmin) {
            const { error: restoreError } = await admin
              .from("profiles")
              .update({ role: "Admin", updated_at: new Date().toISOString() })
              .eq("id", targetId);
            if (restoreError) console.error("Could not restore Admin role after account deletion failed:", restoreError);
          }
          throw error;
        }
        const { error: profileError } = await admin.from("profiles").delete().eq("id", targetId);
        if (profileError) {
          console.error("User account was deleted, but its directory profile could not be removed:", profileError);
          return jsonResponse({ ok: true, warning: "The account was deleted, but its directory profile needs cleanup." });
        }
        return jsonResponse({ ok: true });
      }

      const blocked = payload.action === "blockUser";
      const { error: authError } = await admin.auth.admin.updateUserById(targetId, {
        ban_duration: blocked ? "876000h" : "none",
      });
      if (authError) throw authError;

      const { error: statusError } = await admin
        .from("profiles")
        .update({ status: blocked ? "Inactive" : "Activated", updated_at: new Date().toISOString() })
        .eq("id", targetId);
      if (statusError) {
        const { error: rollbackError } = await admin.auth.admin.updateUserById(targetId, {
          ban_duration: blocked ? "none" : "876000h",
        });
        if (rollbackError) console.error("Could not roll back the Auth block after profile update failed:", rollbackError);
        throw statusError;
      }
      return jsonResponse({ ok: true, status: blocked ? "Inactive" : "Activated" });
    }

    if (payload.action === "deleteSelf") {
      if (!callerIsAdmin) throw new AuthorizationError("Only an Admin can delete user accounts.");
      const wasAdmin = callerProfile.role === "Admin";
      if (wasAdmin) {
        const { error } = await admin
          .from("profiles")
          .update({ role: "User", updated_at: new Date().toISOString() })
          .eq("id", caller.id);
        if (error) throw error;
      }
      const { error } = await admin.auth.admin.deleteUser(caller.id);
      if (error) {
        if (wasAdmin) {
          const { error: restoreError } = await admin
            .from("profiles")
            .update({ role: "Admin", updated_at: new Date().toISOString() })
            .eq("id", caller.id);
          if (restoreError) console.error("Could not restore Admin role after self-deletion failed:", restoreError);
        }
        throw error;
      }

      const { error: profileError } = await admin.from("profiles").delete().eq("id", caller.id);
      if (profileError) {
        console.error("Account was deleted, but its directory profile could not be removed:", profileError);
        return jsonResponse({ ok: true, warning: "Your account was deleted, but its directory profile needs cleanup." });
      }
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: "Unknown account action." }, 400);
  } catch (error) {
    console.error("Account operation failed:", error);
    return jsonResponse(
      { error: getErrorMessage(error) },
      error instanceof AuthorizationError ? 403
        : error instanceof RequestError ? error.status
          : error instanceof EmailChangeError ? error.status : 500,
    );
  }
});
