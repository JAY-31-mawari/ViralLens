import { Router } from "express";
import { login, me, signup, updateMe } from "../controllers/auth.controller";
import { authenticateToken } from "../middleware/auth.middleware";

const router = Router();

router.post("/signup", signup);
router.post("/login", login);
router.get("/me", authenticateToken, me);
router.patch("/me", authenticateToken, updateMe);

export default router;
