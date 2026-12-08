/**
 * Centralized Permission Registry for Tonygists App Store
 * Supports granular role-based access control (RBAC) across all 4 canonical roles:
 * - user
 * - developer
 * - admin
 * - super_admin
 * 
 * Provides backward-compatible mappings between legacy boolean flags
 * (e.g. publishApps, canPublishApps) and canonical dot-notation keys (e.g. apps.publish).
 */

export interface PermissionDefinition {
  id: string;
  label: string;
  description: string;
  category: PermissionCategory;
  defaultRoles: Array<"user" | "developer" | "admin" | "super_admin">;
  legacyKey?: string;
  legacyPrivilegeKey?: string;
}

export type PermissionCategory =
  | "apps"
  | "users"
  | "ads"
  | "reviews"
  | "marketing"
  | "countdowns"
  | "analytics"
  | "system";

export interface PermissionCategoryMeta {
  id: PermissionCategory;
  label: string;
  description: string;
  iconName: string;
}

export const PERMISSION_CATEGORIES: PermissionCategoryMeta[] = [
  {
    id: "apps",
    label: "Applications & APK Management",
    description: "Manage app listings, metadata, versions, release tracks, and APK files.",
    iconName: "FolderApp",
  },
  {
    id: "users",
    label: "User Management & Access Control",
    description: "Inspect users, manage roles, adjust permissions, and control access.",
    iconName: "Users",
  },
  {
    id: "ads",
    label: "Advertising & HTML Code Manager",
    description: "Manage Adsterra, Google AdSense, and custom HTML advertising blocks.",
    iconName: "Megaphone",
  },
  {
    id: "reviews",
    label: "Ratings, Reviews & Community",
    description: "Moderate user reviews, publish developer responses, and manage ratings.",
    iconName: "Star",
  },
  {
    id: "marketing",
    label: "Marketing & Communications",
    description: "Send push alerts, broadcast announcements, and create promotional coupons.",
    iconName: "Bell",
  },
  {
    id: "countdowns",
    label: "Smart Countdown Manager",
    description: "Create, customize, schedule, publish, and embed countdown timers across sites.",
    iconName: "Clock",
  },
  {
    id: "analytics",
    label: "Analytics & Store Metrics",
    description: "Access download statistics, user engagement analytics, and telemetry.",
    iconName: "BarChart",
  },
  {
    id: "system",
    label: "System Settings & Administration",
    description: "Configure store policies, SEO, storage retention, and inspect audit logs.",
    iconName: "Settings",
  },
];

export const ALL_PERMISSIONS: PermissionDefinition[] = [
  // Apps
  {
    id: "apps.create",
    label: "Create App Listings",
    description: "Submit new applications and draft store listings.",
    category: "apps",
    defaultRoles: ["developer", "admin", "super_admin"],
  },
  {
    id: "apps.edit_own",
    label: "Edit Own Applications",
    description: "Update metadata, screenshots, and descriptions of apps owned by the user.",
    category: "apps",
    defaultRoles: ["developer", "admin", "super_admin"],
  },
  {
    id: "apps.edit_all",
    label: "Edit Any Application",
    description: "Modify any application listed on the store regardless of ownership.",
    category: "apps",
    defaultRoles: ["admin", "super_admin"],
    legacyKey: "editOtherDevelopersApps",
    legacyPrivilegeKey: "canEditOtherApps",
  },
  {
    id: "apps.upload_apk",
    label: "Upload & Update APKs",
    description: "Upload APK binaries and package releases to Cloudflare R2 storage.",
    category: "apps",
    defaultRoles: ["developer", "admin", "super_admin"],
  },
  {
    id: "apps.publish",
    label: "Publish & Unpublish Apps",
    description: "Toggle application visibility, publish to the public storefront, or unpublish.",
    category: "apps",
    defaultRoles: ["admin", "super_admin"],
    legacyKey: "publishApps",
    legacyPrivilegeKey: "canPublishApps",
  },
  {
    id: "apps.delete",
    label: "Delete Applications & APKs",
    description: "Permanently delete apps, releases, and linked cloud assets.",
    category: "apps",
    defaultRoles: ["admin", "super_admin"],
    legacyKey: "deleteApps",
    legacyPrivilegeKey: "canDeleteApps",
  },
  {
    id: "apps.manage_versions",
    label: "Manage Version History",
    description: "View version history, revert to prior releases, and manage APK versions.",
    category: "apps",
    defaultRoles: ["developer", "admin", "super_admin"],
  },
  {
    id: "apps.manage_releases",
    label: "Manage Release Tracks",
    description: "Configure release tracks (Production, Beta, Alpha, Internal testing).",
    category: "apps",
    defaultRoles: ["developer", "admin", "super_admin"],
  },

  // Users
  {
    id: "users.view",
    label: "View Users & Profiles",
    description: "Browse registered users, download histories, and account statuses.",
    category: "users",
    defaultRoles: ["admin", "super_admin"],
  },
  {
    id: "users.edit",
    label: "Edit User Profiles",
    description: "Modify user display names, verification status, and contact details.",
    category: "users",
    defaultRoles: ["admin", "super_admin"],
  },
  {
    id: "users.manage_roles",
    label: "Manage Roles & Status",
    description: "Promote or demote user roles (User, Developer, Admin, Super Admin).",
    category: "users",
    defaultRoles: ["super_admin"],
    legacyKey: "manageUsersRoles",
    legacyPrivilegeKey: "canManageUsers",
  },
  {
    id: "users.manage_permissions",
    label: "Manage Granular Privileges",
    description: "Tick or untick specific permission flags on user accounts.",
    category: "users",
    defaultRoles: ["super_admin"],
  },

  // Advertising & HTML Blocks
  {
    id: "ads.view",
    label: "View Advertising Blocks",
    description: "Inspect active HTML banners, Adsterra scripts, and AdSense blocks.",
    category: "ads",
    defaultRoles: ["admin", "super_admin"],
  },
  {
    id: "ads.manage",
    label: "Manage Advertising & HTML",
    description: "Create, edit, toggle, sandbox, and delete HTML blocks and Adsterra widgets.",
    category: "ads",
    defaultRoles: ["admin", "super_admin"],
  },
  {
    id: "ads.diagnostics",
    label: "Access Ad Diagnostics",
    description: "View delivery health, iframe rendering status, and Cloudflare D1/R2 sync.",
    category: "ads",
    defaultRoles: ["admin", "super_admin"],
  },

  // Reviews
  {
    id: "reviews.moderate",
    label: "Moderate User Reviews",
    description: "Approve, pin, hide, or delete ratings and written user feedback.",
    category: "reviews",
    defaultRoles: ["admin", "super_admin"],
  },
  {
    id: "reviews.reply",
    label: "Reply to Reviews",
    description: "Post official developer or admin responses to user feedback.",
    category: "reviews",
    defaultRoles: ["developer", "admin", "super_admin"],
  },

  // Marketing
  {
    id: "push_notifications.manage",
    label: "Broadcast Push Notifications",
    description: "Send push alerts, updates, and store notifications to subscribers.",
    category: "marketing",
    defaultRoles: ["admin", "super_admin"],
    legacyKey: "broadcastPushNotifications",
    legacyPrivilegeKey: "canBroadcastNotifications",
  },
  {
    id: "announcements.manage",
    label: "Manage Store Announcements",
    description: "Create and publish global notification banners and promotional alerts.",
    category: "marketing",
    defaultRoles: ["admin", "super_admin"],
  },
  {
    id: "coupons.manage",
    label: "Manage Discount Coupons",
    description: "Generate promo codes, configure redemption limits, and monitor usage.",
    category: "marketing",
    defaultRoles: ["admin", "super_admin"],
    legacyKey: "generateCoupons",
    legacyPrivilegeKey: "canManageCoupons",
  },

  // Smart Countdown Manager
  {
    id: "countdowns.view",
    label: "View Countdowns",
    description: "Browse countdown events, schedules, preview renders, and embed snippets.",
    category: "countdowns",
    defaultRoles: ["admin", "super_admin"],
  },
  {
    id: "countdowns.create",
    label: "Create Countdowns",
    description: "Create new countdown events and duplicate existing countdown campaigns.",
    category: "countdowns",
    defaultRoles: ["admin", "super_admin"],
  },
  {
    id: "countdowns.edit",
    label: "Edit Countdowns",
    description: "Modify titles, descriptions, dates, completion messages, and event content.",
    category: "countdowns",
    defaultRoles: ["admin", "super_admin"],
  },
  {
    id: "countdowns.delete",
    label: "Delete Countdowns",
    description: "Permanently remove countdown events and uploaded countdown background assets.",
    category: "countdowns",
    defaultRoles: ["admin", "super_admin"],
  },
  {
    id: "countdowns.publish",
    label: "Publish & Activate Countdowns",
    description: "Activate, deactivate, publish, unpublish, schedule, and set default countdowns.",
    category: "countdowns",
    defaultRoles: ["admin", "super_admin"],
  },
  {
    id: "countdowns.configure",
    label: "Configure Countdown Themes & Domains",
    description: "Customize gradients, colors, background images, branding, and allowed websites.",
    category: "countdowns",
    defaultRoles: ["admin", "super_admin"],
  },

  // Analytics
  {
    id: "analytics.view_own",
    label: "View Own App Analytics",
    description: "Inspect downloads, ratings, and telemetry for user's own apps.",
    category: "analytics",
    defaultRoles: ["developer", "admin", "super_admin"],
  },
  {
    id: "analytics.view_all",
    label: "View Global Store Analytics",
    description: "Access store-wide analytics, total downloads, and aggregate telemetry.",
    category: "analytics",
    defaultRoles: ["admin", "super_admin"],
  },

  // System & Settings
  {
    id: "about.manage",
    label: "Manage About Section",
    description: "Edit store brand details, company bio, team info, and public contact channels.",
    category: "system",
    defaultRoles: ["admin", "super_admin"],
    legacyKey: "editAbout",
    legacyPrivilegeKey: "canManageAboutSection",
  },
  {
    id: "settings.manage",
    label: "Manage System Settings",
    description: "Configure storewide settings, Cloudflare integration, and payment options.",
    category: "system",
    defaultRoles: ["super_admin"],
    legacyPrivilegeKey: "canManagePaymentApis",
  },
  {
    id: "settings.seo_manage",
    label: "Manage Play Store SEO",
    description: "Configure Google Play Store SEO, meta keywords, and indexing rules.",
    category: "system",
    defaultRoles: ["admin", "super_admin"],
    legacyKey: "managePlayStoreSeo",
    legacyPrivilegeKey: "canManagePlayStore",
  },
  {
    id: "storage.cleanup",
    label: "Manage Storage & Retention",
    description: "Execute R2 APK storage audits, clean old versions, and enforce retention.",
    category: "system",
    defaultRoles: ["admin", "super_admin"],
    legacyPrivilegeKey: "canManageStorageCleanup",
  },
  {
    id: "audit_logs.view",
    label: "View Audit & Security Logs",
    description: "Review audit trails, admin activity, role changes, and system events.",
    category: "system",
    defaultRoles: ["super_admin"],
  },
];

export type CanonicalRole = "user" | "developer" | "admin" | "super_admin";

export const VALID_ROLES: CanonicalRole[] = ["user", "developer", "admin", "super_admin"];
export const PRIMARY_OWNER_EMAIL = "tonygiststv@gmail.com";
export const CANONICAL_PERMISSION_IDS: string[] = ALL_PERMISSIONS.map((p) => p.id);

export function isProtectedOwnerEmail(email?: string | null): boolean {
  return String(email || "").trim().toLowerCase() === PRIMARY_OWNER_EMAIL;
}

export function normalizeUserRole(rawRole?: unknown, email?: string | null): CanonicalRole {
  if (isProtectedOwnerEmail(email)) {
    return "super_admin";
  }
  const normalized = String(rawRole || "").trim().toLowerCase();
  if (
    normalized === "user" ||
    normalized === "developer" ||
    normalized === "admin" ||
    normalized === "super_admin"
  ) {
    return normalized;
  }
  return "user";
}

export function validateAndSanitizePermissions(rawPermissions?: unknown): Record<string, boolean> {
  const cleaned: Record<string, boolean> = {};
  if (!rawPermissions || typeof rawPermissions !== "object" || Array.isArray(rawPermissions)) {
    return cleaned;
  }
  const input = rawPermissions as Record<string, unknown>;
  for (const perm of ALL_PERMISSIONS) {
    if (typeof input[perm.id] === "boolean") {
      cleaned[perm.id] = input[perm.id] as boolean;
    } else if (perm.legacyKey && typeof input[perm.legacyKey] === "boolean") {
      cleaned[perm.id] = input[perm.legacyKey] as boolean;
    } else if (perm.legacyPrivilegeKey && typeof input[perm.legacyPrivilegeKey] === "boolean") {
      cleaned[perm.id] = input[perm.legacyPrivilegeKey] as boolean;
    }
  }
  return cleaned;
}

/**
 * Get default permissions dictionary for a given role
 */
export function getDefaultPermissionsForRole(
  role: CanonicalRole
): Record<string, boolean> {
  const result: Record<string, boolean> = {};

  for (const perm of ALL_PERMISSIONS) {
    if (role === "super_admin") {
      result[perm.id] = true;
    } else {
      result[perm.id] = perm.defaultRoles.includes(role);
    }
  }

  return result;
}

/**
 * Convert granular dot-notation permissions map to legacy boolean structures
 * to maintain 100% backward compatibility with all legacy code and endpoints.
 */
export function syncPermissionsToLegacy(
  permissions: Record<string, boolean>
): {
  permissions: Record<string, boolean> & {
    publishApps: boolean;
    editOtherDevelopersApps: boolean;
    deleteApps: boolean;
    manageUsersRoles: boolean;
    generateCoupons: boolean;
    broadcastPushNotifications: boolean;
    editAbout: boolean;
    managePlayStoreSeo: boolean;
  };
  adminPrivileges: {
    canPublishApps: boolean;
    canEditOtherApps: boolean;
    canDeleteApps: boolean;
    canManageUsers: boolean;
    canManageCoupons: boolean;
    canBroadcastNotifications: boolean;
    canManagePaymentApis: boolean;
    canManageAboutSection: boolean;
    canManagePlayStore: boolean;
    canManageStorageCleanup: boolean;
  };
} {
  const canonical = validateAndSanitizePermissions(permissions);
  const publish = !!(canonical["apps.publish"] ?? permissions["publishApps"]);
  const editAll = !!(canonical["apps.edit_all"] ?? permissions["editOtherDevelopersApps"]);
  const del = !!(canonical["apps.delete"] ?? permissions["deleteApps"]);
  const manageUsers = !!(canonical["users.manage_roles"] ?? canonical["users.manage_permissions"] ?? permissions["manageUsersRoles"]);
  const coupons = !!(canonical["coupons.manage"] ?? permissions["generateCoupons"]);
  const broadcast = !!(canonical["push_notifications.manage"] ?? permissions["broadcastPushNotifications"]);
  const about = !!(canonical["about.manage"] ?? permissions["editAbout"]);
  const seo = !!(canonical["settings.seo_manage"] ?? permissions["managePlayStoreSeo"]);
  const payments = !!(canonical["settings.manage"] ?? permissions["canManagePaymentApis"]);
  const storage = !!(canonical["storage.cleanup"] ?? permissions["canManageStorageCleanup"]);

  const legacyPermissions = {
    ...canonical,
    publishApps: publish,
    editOtherDevelopersApps: editAll,
    deleteApps: del,
    manageUsersRoles: manageUsers,
    generateCoupons: coupons,
    broadcastPushNotifications: broadcast,
    editAbout: about,
    managePlayStoreSeo: seo,
  };

  const adminPrivileges = {
    canPublishApps: publish,
    canEditOtherApps: editAll,
    canDeleteApps: del,
    canManageUsers: manageUsers,
    canManageCoupons: coupons,
    canBroadcastNotifications: broadcast,
    canManagePaymentApis: payments,
    canManageAboutSection: about,
    canManagePlayStore: seo,
    canManageStorageCleanup: storage,
  };

  return { permissions: legacyPermissions, adminPrivileges };
}

/**
 * Hydrates permissions from an existing user object, ensuring that legacy fields
 * are properly mapped to canonical dot-notation keys without losing custom settings.
 */
export function hydrateUserPermissions(
  role: CanonicalRole,
  existingPermissions?: Record<string, any> | null,
  existingPrivileges?: Record<string, any> | null
): Record<string, boolean> {
  const effectiveRole = normalizeUserRole(role);
  const result: Record<string, boolean> = getDefaultPermissionsForRole(effectiveRole);

  if (effectiveRole === "super_admin") {
    return result;
  }

  const perms =
    existingPermissions && typeof existingPermissions === "object" && !Array.isArray(existingPermissions)
      ? existingPermissions
      : null;
  const privs =
    existingPrivileges && typeof existingPrivileges === "object" && !Array.isArray(existingPrivileges)
      ? existingPrivileges
      : null;

  for (const perm of ALL_PERMISSIONS) {
    if (perms && typeof perms[perm.id] === "boolean") {
      result[perm.id] = perms[perm.id];
    } else if (perms && perm.legacyKey && typeof perms[perm.legacyKey] === "boolean") {
      result[perm.id] = perms[perm.legacyKey];
    } else if (privs && perm.legacyPrivilegeKey && typeof privs[perm.legacyPrivilegeKey] === "boolean") {
      result[perm.id] = privs[perm.legacyPrivilegeKey];
    } else if (perms && perm.legacyPrivilegeKey && typeof perms[perm.legacyPrivilegeKey] === "boolean") {
      result[perm.id] = perms[perm.legacyPrivilegeKey];
    }
  }

  return result;
}

/**
 * Check if a user possesses a specific permission.
 * Strictly evaluates all canonical permissions and their legacy aliases.
 */
export function hasUserPermission(
  user: {
    email?: string;
    role?: string;
    permissions?: Record<string, any>;
    adminPrivileges?: Record<string, any>;
  } | null | undefined,
  permissionId: string
): boolean {
  if (!user) return false;

  const effectiveRole = normalizeUserRole(user.role, user.email);
  if (effectiveRole === "super_admin") {
    return true;
  }

  const hydrated = hydrateUserPermissions(effectiveRole, user.permissions, user.adminPrivileges);

  const def = ALL_PERMISSIONS.find(
    (p) =>
      p.id === permissionId ||
      p.legacyKey === permissionId ||
      p.legacyPrivilegeKey === permissionId
  );

  if (def) {
    return hydrated[def.id] === true;
  }

  return hydrated[permissionId] === true;
}


