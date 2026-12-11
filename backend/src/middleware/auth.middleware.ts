import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { AppError } from "../utils/appError";

interface JwtPayload {
  userId: string;
  email: string;
}

export function authenticateToken(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return next(new AppError("Authentication token is required", 401));
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return next(new AppError("Authentication token is required", 401));
  }

  try {
    const decoded = jwt.verify(token, env.jwtSecret) as JwtPayload;
    if (!decoded.userId || !decoded.email) {
      return next(new AppError("Invalid authentication token", 401));
    }

    req.user = {
      userId: decoded.userId,
      email: decoded.email,
    };
    next();
  } catch {
    next(new AppError("Invalid or expired authentication token", 401));
  }
}
