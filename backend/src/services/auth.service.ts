import bcrypt from "bcryptjs";
import jwt, { SignOptions } from "jsonwebtoken";
import { query } from "../config/db";
import { env } from "../config/env";
import { AppError } from "../utils/appError";

interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  created_at: string;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

function toPublicUser(row: Omit<UserRow, "password_hash">): PublicUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: row.created_at,
  };
}

function signToken(user: { id: string; email: string }): string {
  const options: SignOptions = {
    expiresIn: env.jwtExpiresIn as SignOptions["expiresIn"],
  };
  return jwt.sign({ userId: user.id, email: user.email }, env.jwtSecret, options);
}

export async function signupUser(params: {
  name: string;
  email: string;
  password: string;
}): Promise<{ user: PublicUser; token: string }> {
  const name = params.name?.trim();
  const email = params.email?.trim().toLowerCase();
  const password = params.password;

  if (!name) {
    throw new AppError("Name is required", 400);
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError("A valid email is required", 400);
  }
  if (!password || password.length < 6) {
    throw new AppError("Password must be at least 6 characters", 400);
  }

  const existing = await query<{ id: string }>(
    "SELECT id FROM users WHERE email = $1",
    [email]
  );
  if (existing.rows.length > 0) {
    throw new AppError("An account with this email already exists", 409);
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const inserted = await query<Omit<UserRow, "password_hash">>(
    `INSERT INTO users (name, email, password_hash)
     VALUES ($1, $2, $3)
     RETURNING id, name, email, created_at`,
    [name, email, passwordHash]
  );

  const user = toPublicUser(inserted.rows[0]);
  const token = signToken(user);

  return { user, token };
}

export async function loginUser(params: {
  email: string;
  password: string;
}): Promise<{ user: PublicUser; token: string }> {
  const email = params.email?.trim().toLowerCase();
  const password = params.password;

  if (!email || !password) {
    throw new AppError("Email and password are required", 400);
  }

  const result = await query<UserRow>(
    "SELECT id, name, email, password_hash, created_at FROM users WHERE email = $1",
    [email]
  );

  const row = result.rows[0];
  if (!row) {
    throw new AppError("Invalid email or password", 401);
  }

  const isValid = await bcrypt.compare(password, row.password_hash);
  if (!isValid) {
    throw new AppError("Invalid email or password", 401);
  }

  const user = toPublicUser(row);
  const token = signToken(user);

  return { user, token };
}

export async function getUserById(userId: string): Promise<PublicUser> {
  const result = await query<Omit<UserRow, "password_hash">>(
    "SELECT id, name, email, created_at FROM users WHERE id = $1",
    [userId]
  );

  const row = result.rows[0];
  if (!row) {
    throw new AppError("User not found", 404);
  }

  return toPublicUser(row);
}

export async function updateUserName(
  userId: string,
  name: string
): Promise<PublicUser> {
  const trimmed = name?.trim();
  if (!trimmed) {
    throw new AppError("Name is required", 400);
  }

  const result = await query<Omit<UserRow, "password_hash">>(
    `UPDATE users
     SET name = $1
     WHERE id = $2
     RETURNING id, name, email, created_at`,
    [trimmed, userId]
  );

  const row = result.rows[0];
  if (!row) {
    throw new AppError("User not found", 404);
  }

  return toPublicUser(row);
}
