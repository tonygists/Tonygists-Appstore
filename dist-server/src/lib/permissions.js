"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.ALL_PERMISSIONS = exports.PERMISSION_CATEGORIES = void 0;
exports.getDefaultPermissionsForRole = getDefaultPermissionsForRole;
exports.syncPermissionsToLegacy = syncPermissionsToLegacy;
exports.hydrateUserPermissions = hydrateUserPermissions;
exports.hasUserPermission = hasUserPermission;
exports.PERMISSION_CATEGORIES = [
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
exports.ALL_PERMISSIONS = [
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
/**
 * Get default permissions dictionary for a given role
 */
function getDefaultPermissionsForRole(role) {
    const result = {};
    for (const perm of exports.ALL_PERMISSIONS) {
        if (role === "super_admin") {
            result[perm.id] = true;
        }
        else {
            result[perm.id] = perm.defaultRoles.includes(role);
        }
    }
    return result;
}
/**
 * Convert granular dot-notation permissions map to legacy boolean structures
 * to maintain 100% backward compatibility with all legacy code and endpoints.
 */
function syncPermissionsToLegacy(permissions) {
    const publish = !!(permissions["apps.publish"] ?? permissions["publishApps"]);
    const editAll = !!(permissions["apps.edit_all"] ?? permissions["editOtherDevelopersApps"]);
    const del = !!(permissions["apps.delete"] ?? permissions["deleteApps"]);
    const manageUsers = !!(permissions["users.manage_roles"] ?? permissions["users.manage_permissions"] ?? permissions["manageUsersRoles"]);
    const coupons = !!(permissions["coupons.manage"] ?? permissions["generateCoupons"]);
    const broadcast = !!(permissions["push_notifications.manage"] ?? permissions["broadcastPushNotifications"]);
    const about = !!(permissions["about.manage"] ?? permissions["editAbout"]);
    const seo = !!(permissions["settings.seo_manage"] ?? permissions["managePlayStoreSeo"]);
    const payments = !!(permissions["settings.manage"] ?? permissions["canManagePaymentApis"]);
    const storage = !!(permissions["storage.cleanup"] ?? permissions["canManageStorageCleanup"]);
    const legacyPermissions = {
        ...permissions,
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
function hydrateUserPermissions(role, existingPermissions, existingPrivileges) {
    const defaults = getDefaultPermissionsForRole(role);
    const result = { ...defaults };
    if (existingPermissions && typeof existingPermissions === "object") {
        for (const [key, val] of Object.entries(existingPermissions)) {
            if (typeof val === "boolean") {
                result[key] = val;
            }
        }
    }
    // Map legacy permission fields if explicit dot-notation is not set
    if (existingPermissions) {
        if (existingPermissions.publishApps !== undefined && existingPermissions["apps.publish"] === undefined) {
            result["apps.publish"] = !!existingPermissions.publishApps;
        }
        if (existingPermissions.editOtherDevelopersApps !== undefined && existingPermissions["apps.edit_all"] === undefined) {
            result["apps.edit_all"] = !!existingPermissions.editOtherDevelopersApps;
        }
        if (existingPermissions.deleteApps !== undefined && existingPermissions["apps.delete"] === undefined) {
            result["apps.delete"] = !!existingPermissions.deleteApps;
        }
        if (existingPermissions.manageUsersRoles !== undefined && existingPermissions["users.manage_roles"] === undefined) {
            result["users.manage_roles"] = !!existingPermissions.manageUsersRoles;
        }
        if (existingPermissions.generateCoupons !== undefined && existingPermissions["coupons.manage"] === undefined) {
            result["coupons.manage"] = !!existingPermissions.generateCoupons;
        }
        if (existingPermissions.broadcastPushNotifications !== undefined && existingPermissions["push_notifications.manage"] === undefined) {
            result["push_notifications.manage"] = !!existingPermissions.broadcastPushNotifications;
        }
        if (existingPermissions.editAbout !== undefined && existingPermissions["about.manage"] === undefined) {
            result["about.manage"] = !!existingPermissions.editAbout;
        }
        if (existingPermissions.managePlayStoreSeo !== undefined && existingPermissions["settings.seo_manage"] === undefined) {
            result["settings.seo_manage"] = !!existingPermissions.managePlayStoreSeo;
        }
    }
    // Map legacy adminPrivileges if present
    if (existingPrivileges && typeof existingPrivileges === "object") {
        if (existingPrivileges.canPublishApps !== undefined && result["apps.publish"] === undefined) {
            result["apps.publish"] = !!existingPrivileges.canPublishApps;
        }
        if (existingPrivileges.canEditOtherApps !== undefined && result["apps.edit_all"] === undefined) {
            result["apps.edit_all"] = !!existingPrivileges.canEditOtherApps;
        }
        if (existingPrivileges.canDeleteApps !== undefined && result["apps.delete"] === undefined) {
            result["apps.delete"] = !!existingPrivileges.canDeleteApps;
        }
        if (existingPrivileges.canManageUsers !== undefined && result["users.manage_roles"] === undefined) {
            result["users.manage_roles"] = !!existingPrivileges.canManageUsers;
        }
        if (existingPrivileges.canManageCoupons !== undefined && result["coupons.manage"] === undefined) {
            result["coupons.manage"] = !!existingPrivileges.canManageCoupons;
        }
        if (existingPrivileges.canBroadcastNotifications !== undefined && result["push_notifications.manage"] === undefined) {
            result["push_notifications.manage"] = !!existingPrivileges.canBroadcastNotifications;
        }
        if (existingPrivileges.canManageAboutSection !== undefined && result["about.manage"] === undefined) {
            result["about.manage"] = !!existingPrivileges.canManageAboutSection;
        }
        if (existingPrivileges.canManagePlayStore !== undefined && result["settings.seo_manage"] === undefined) {
            result["settings.seo_manage"] = !!existingPrivileges.canManagePlayStore;
        }
        if (existingPrivileges.canManagePaymentApis !== undefined && result["settings.manage"] === undefined) {
            result["settings.manage"] = !!existingPrivileges.canManagePaymentApis;
        }
        if (existingPrivileges.canManageStorageCleanup !== undefined && result["storage.cleanup"] === undefined) {
            result["storage.cleanup"] = !!existingPrivileges.canManageStorageCleanup;
        }
    }
    // Super Admin always has full access
    if (role === "super_admin") {
        for (const perm of exports.ALL_PERMISSIONS) {
            result[perm.id] = true;
        }
    }
    return result;
}
/**
 * Check if a user possesses a specific permission
 */
function hasUserPermission(user, permissionId) {
    if (!user)
        return false;
    // Designated store owner / super admin override
    const normalizedEmail = (user.email || "").toLowerCase().trim();
    if (normalizedEmail === "tonygiststv@gmail.com" ||
        normalizedEmail === "tonygists2@gmail.com" ||
        normalizedEmail === "tonygists@gmail.com" ||
        normalizedEmail === "admin@tonygists.com" ||
        user.role === "super_admin") {
        return true;
    }
    const perms = user.permissions || {};
    if (perms[permissionId] === true)
        return true;
    // Check legacy aliases and bidirectional permission keys
    const def = exports.ALL_PERMISSIONS.find((p) => p.id === permissionId ||
        p.legacyKey === permissionId ||
        p.legacyPrivilegeKey === permissionId);
    if (def) {
        if (perms[def.id] === true)
            return true;
        if (def.legacyKey && perms[def.legacyKey] === true)
            return true;
        if (def.legacyPrivilegeKey &&
            (perms[def.legacyPrivilegeKey] === true || user.adminPrivileges?.[def.legacyPrivilegeKey] === true)) {
            return true;
        }
    }
    // Admin role default check for user role management
    if (user.role === "admin") {
        if (permissionId === "manageUsersRoles" ||
            permissionId === "users.manage_roles" ||
            permissionId === "users.manage_all" ||
            permissionId === "canManageUsers") {
            if (perms.manageUsersRoles !== false &&
                perms["users.manage_roles"] !== false &&
                user.adminPrivileges?.canManageUsers !== false) {
                return true;
            }
        }
    }
    return false;
}
