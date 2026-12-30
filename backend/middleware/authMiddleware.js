
import jwt from "jsonwebtoken";
import User from "../models/User.js";

const protect = async (req, res, next) => {
  let decoded;
  try {
    const authHeader = req.headers.authorization;

    // Check authorization header
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    // Extract token
    const token = authHeader.split(" ")[1];

    // Verify token
    decoded = jwt.verify(
      token,
      process.env.JWT_SECRET,
      { algorithms: ["HS256"] }
    );
    if (typeof decoded.id !== "string" || !decoded.id) throw new Error("Invalid token subject");
    if (decoded.tokenVersion !== undefined
      && (!Number.isSafeInteger(decoded.tokenVersion) || decoded.tokenVersion < 0)) {
      throw new Error("Invalid token version");
    }
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired authentication token",
    });
  }

  try {
    const user = await User.findById(decoded.id);
    if (!user || (decoded.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired authentication token",
      });
    }

    req.user = { id: decoded.id };
    return next();
  } catch (error) {
    return next(error);
  }
};

export default protect;
