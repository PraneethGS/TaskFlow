
import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import { pathToFileURL } from "node:url";
import authRoutes from "./routes/authRoutes.js";
import taskRoutes from "./routes/taskRoutes.js";
// Load environment variables
dotenv.config();

// Create Express application
export const app = express();

export function validateEnvironment(env = process.env) {
  for (const variable of ["MONGO_URI", "JWT_SECRET", "CLIENT_URL"]) {
    if (!env[variable]) throw new Error(`Missing environment variable: ${variable}`);
  }
  if (env.JWT_SECRET.length < 32) throw new Error("JWT_SECRET must be at least 32 characters long");
}

// Middleware
app.use(
  cors({
    origin: process.env.CLIENT_URL,
    credentials: true,
  })
);

app.use(express.json({ limit: "10kb" }));
app.get("/api/health/live", (req, res) => res.json({ success: true, status: "ok" }));
app.get("/api/health/ready", (req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).json({ success: ready, database: ready ? "connected" : "disconnected" });
});
app.use("/api/auth", authRoutes);
app.use("/api/tasks", taskRoutes);
// Basic welcome route
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Welcome to TaskFlow API",
  });
});

// Health check route
app.get("/api/health", (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({
    success: connected,
    server: "running",
    database:
      mongoose.connection.readyState === 1
        ? "connected"
        : "disconnected",
  });
});

// Handle unknown routes
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API endpoint not found",
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("Server Error:", err.message);
  if (err.name === "ValidationError" || err.name === "CastError") {
    return res.status(400).json({ success: false, message: "Invalid request data" });
  }
  if (err.name === "SyntaxError" && err.status === 400) {
    return res.status(400).json({ success: false, message: "Malformed JSON request" });
  }

  res.status(err.status || 500).json({
    success: false,
    message: err.status && err.status < 500 ? err.message : "Internal server error",
  });
});

// Start server only after database connection
export const startServer = async () => {
  try {
    validateEnvironment();
    await mongoose.connect(process.env.MONGO_URI);

    console.log("MongoDB connected successfully");

    const PORT = process.env.PORT || 5000;

    const server = app.listen(PORT, () => {
      console.log(`TaskFlow API running on port ${PORT}`);
    });

    // Graceful shutdown
    const shutdown = async (signal) => {
      console.log(`${signal} received. Shutting down...`);

      server.close(async () => {
        await mongoose.disconnect();
        console.log("MongoDB disconnected");
        process.exit(0);
      });
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startServer();
