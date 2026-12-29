// True inside the Android app, which adds this marker to its browser user agent.
export const IN_APP = navigator.userAgent.includes("RockfortApp");

// Housekeeping staff in the app see only their own work, attendance and salary.
export const isStaffApp = (role) => IN_APP && role === "housekeeping";
