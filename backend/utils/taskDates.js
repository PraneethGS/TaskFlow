export const utcStartOfDay = (value = new Date()) => {
  const day = new Date(value);
  day.setUTCHours(0, 0, 0, 0);
  return day;
};

export const isTaskOverdue = (dueDate, status, now = new Date()) =>
  Boolean(dueDate) && status !== "Completed" && new Date(dueDate) < utcStartOfDay(now);
