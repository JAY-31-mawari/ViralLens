import { NextFunction, Request, Response } from "express";
import {
  getUserById,
  loginUser,
  signupUser,
  updateUserName,
} from "../services/auth.service";
import { AppError } from "../utils/appError";

export async function signup(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { name, email, password } = req.body;
    const result = await signupUser({ name, email, password });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

export async function login(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { email, password } = req.body;
    const result = await loginUser({ email, password });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function me(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }
    const user = await getUserById(req.user.userId);
    res.status(200).json({ user });
  } catch (err) {
    next(err);
  }
}

export async function updateMe(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }
    const { name } = req.body;
    const user = await updateUserName(req.user.userId, name);
    res.status(200).json({ user });
  } catch (err) {
    next(err);
  }
}
