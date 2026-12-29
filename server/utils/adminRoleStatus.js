import User from "../models/User.js";

export const BROKEN_ADMIN_ROLE_MESSAGE = "Your staff access is not set up correctly. Please contact the owner.";

// "adminRole: null" means Full Admin everywhere in this app. But Mongoose also loads null (or undefined)
// when the staff member's Role document no longer exists or the stored value is not a valid id, which
// would silently turn restricted staff into a Full Admin.
//
// So when an admin has no loaded role, look at what is really stored: only null / absent is a Full Admin.
// The raw value is read with lean() because Mongoose's own cast hides some bad values ({} becomes null).
//
// Pass a user whose adminRole has been populated. Errors are deliberately not caught: every caller
// already refuses the request when something throws.
export const hasBrokenAdminRole = async (user) => {
  if (user.role !== "admin" || user.adminRole) return false;

  const stored = await User.findById(user._id).select("adminRole").lean();

  return !stored || (stored.adminRole !== null && stored.adminRole !== undefined);
};
