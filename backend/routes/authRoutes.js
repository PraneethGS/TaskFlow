
import express from "express";
import { body } from "express-validator";

import {
  registerUser,
  loginUser,
  getProfile,
  logoutUser,
} from "../controllers/authController.js";

import protect from "../middleware/authMiddleware.js";
import validateRequest from "../middleware/validateRequest.js";
import { rateLimit } from "express-rate-limit";

const router = express.Router();
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false, message: { success: false, message: "Too many authentication attempts. Try again later." } });
const maxBcryptPasswordBytes = () => body("password")
  .custom((password) => typeof password === "string" && Buffer.byteLength(password, "utf8") <= 72)
  .withMessage("Password must not exceed 72 bytes");

// Registration
router.post(
  "/register",
  authLimiter,
  [
    body("name")
      .trim()
      .isLength({ min: 2, max: 50 })
      .withMessage("Name must be between 2 and 50 characters"),

    body("email")
      .trim()
      .isEmail()
      .withMessage("Enter a valid email"),

    body("password")
      .isLength({ min: 8 })
      .withMessage("Password must contain at least 8 characters"),
    maxBcryptPasswordBytes(),
  ],
  validateRequest,
  registerUser
);

// Login
router.post(
  "/login",
  authLimiter,
  [
    body("email")
      .trim()
      .isEmail()
      .withMessage("Enter a valid email"),

    body("password")
      .notEmpty()
      .withMessage("Password is required"),
    maxBcryptPasswordBytes(),
  ],
  validateRequest,
  loginUser
);

// Protected profile
router.get("/me", protect, getProfile);
router.post("/logout", protect, logoutUser);

export default router;
