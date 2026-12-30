import express from "express";
import { body, param, query } from "express-validator";
import Task from "../models/Task.js";
import mongoose from "mongoose";
import protect from "../middleware/authMiddleware.js";
import validateRequest from "../middleware/validateRequest.js";
import { utcStartOfDay } from "../utils/taskDates.js";

const router = express.Router();
router.use(protect);
const taskFields = [
  body("title").optional().trim().isLength({ min: 1, max: 100 }).withMessage("Title must be between 1 and 100 characters"),
  body("description").optional().isString().isLength({ max: 1000 }).withMessage("Description must be at most 1000 characters"),
  body("status").optional().isIn(["Pending", "In Progress", "Completed"]).withMessage("Invalid status"),
  body("priority").optional().isIn(["Low", "Medium", "High"]).withMessage("Invalid priority"),
  body("dueDate").optional({ nullable: true }).isISO8601().withMessage("Due date must be a valid date"),
];

router.get("/", [
  query("page").optional().isInt({ min: 1 }), query("limit").optional().isInt({ min: 1, max: 100 }),
  query("status").optional().isIn(["Pending", "In Progress", "Completed"]),
  query("priority").optional().isIn(["Low", "Medium", "High"]),
  query("search").optional().isString().isLength({ max: 100 }),
  query("sort").optional().isIn(["createdAt", "dueDate", "priority", "title"]),
  query("overdue").optional().isBoolean(),
], validateRequest, async (req, res, next) => {
  try {
    const page = Number(req.query.page || 1), limit = Number(req.query.limit || 100);
    const filter = { owner: req.user.id };
    if (req.query.status) filter.status = req.query.status;
    if (req.query.priority) filter.priority = req.query.priority;
    if (req.query.overdue === "true") {
      filter.dueDate = { $lt: utcStartOfDay() };
      filter.status = { $ne: "Completed" };
    }
    if (req.query.search) {
      const escaped = req.query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [{ title: { $regex: escaped, $options: "i" } }, { description: { $regex: escaped, $options: "i" } }];
    }
    const sort = req.query.sort || "createdAt";
    const buildTaskQuery = (targetPage) => sort === "priority"
      ? Task.aggregate([
        { $match: filter },
        { $addFields: { priorityOrder: { $switch: { branches: [
          { case: { $eq: ["$priority", "High"] }, then: 3 },
          { case: { $eq: ["$priority", "Medium"] }, then: 2 },
          { case: { $eq: ["$priority", "Low"] }, then: 1 },
        ], default: 0 } } } },
        { $sort: { priorityOrder: -1, createdAt: -1, _id: -1 } }, { $skip: (targetPage - 1) * limit }, { $limit: limit }, { $project: { priorityOrder: 0 } },
      ])
      : Task.find(filter).sort(sort === "title" ? { title: 1, _id: 1 } : sort === "dueDate" ? { dueDate: 1, createdAt: -1, _id: -1 } : { createdAt: -1, _id: -1 }).skip((targetPage - 1) * limit).limit(limit);
    const total = await Task.countDocuments(filter);
    const pages = Math.ceil(total / limit);
    const effectivePage = Math.min(page, Math.max(1, pages));
    const tasks = await buildTaskQuery(effectivePage);
    res.json({ success: true, tasks, pagination: { page: effectivePage, limit, total, pages } });
  } catch (error) { next(error); }
});

router.get("/summary", async (req, res, next) => {
  try {
    const [summary = {}] = await Task.aggregate([
      { $match: { owner: new mongoose.Types.ObjectId(req.user.id) } },
      { $group: {
        _id: null,
        total: { $sum: 1 },
        pending: { $sum: { $cond: [{ $eq: ["$status", "Pending"] }, 1, 0] } },
        progress: { $sum: { $cond: [{ $eq: ["$status", "In Progress"] }, 1, 0] } },
        completed: { $sum: { $cond: [{ $eq: ["$status", "Completed"] }, 1, 0] } },
        high: { $sum: { $cond: [{ $eq: ["$priority", "High"] }, 1, 0] } },
        overdue: { $sum: { $cond: [{ $and: [{ $lt: ["$dueDate", utcStartOfDay()] }, { $ne: ["$status", "Completed"] }] }, 1, 0] } },
      } },
    ]);
    res.json({ success: true, summary: { total: summary.total || 0, pending: summary.pending || 0, progress: summary.progress || 0, completed: summary.completed || 0, high: summary.high || 0, overdue: summary.overdue || 0 } });
  } catch (error) { next(error); }
});

router.post("/", [body("title").trim().isLength({ min: 1, max: 100 }).withMessage("Title is required (max 100 characters)"), ...taskFields.slice(1)], validateRequest, async (req, res, next) => {
  try {
    const { title, description, status, priority, dueDate } = req.body;
    const task = await Task.create({ title, description, status, priority, dueDate, owner: req.user.id });
    res.status(201).json({ success: true, task });
  } catch (error) { next(error); }
});

router.patch("/:id", [param("id").isMongoId().withMessage("Invalid task ID"), ...taskFields], validateRequest, async (req, res, next) => {
  try {
    if (!Object.keys(req.body).length) return res.status(400).json({ success: false, message: "At least one field is required" });
    const updates = {};
    for (const field of ["title", "description", "status", "priority", "dueDate"]) {
      if (Object.hasOwn(req.body, field)) updates[field] = req.body[field];
    }
    if (!Object.keys(updates).length) return res.status(400).json({ success: false, message: "No supported task fields provided" });
    const task = await Task.findOneAndUpdate({ _id: req.params.id, owner: req.user.id }, updates, { new: true, runValidators: true });
    if (!task) return res.status(404).json({ success: false, message: "Task not found" });
    res.json({ success: true, task });
  } catch (error) { next(error); }
});

router.delete("/:id", [param("id").isMongoId().withMessage("Invalid task ID")], validateRequest, async (req, res, next) => {
  try {
    const task = await Task.findOneAndDelete({ _id: req.params.id, owner: req.user.id });
    if (!task) return res.status(404).json({ success: false, message: "Task not found" });
    res.json({ success: true, message: "Task deleted" });
  } catch (error) { next(error); }
});

export default router;
