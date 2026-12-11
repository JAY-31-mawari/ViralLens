import { Router } from "express";
import {
  chatWithDocuments,
  chatWithDocumentsStream,
  deleteDocument,
  getParsedDocument,
  listDocuments,
  searchDocuments,
  uploadDocuments,
} from "../controllers/document.controller";
import { authenticateToken } from "../middleware/auth.middleware";
import { uploadMiddleware } from "../middleware/upload.middleware";

const router = Router();

// All document routes require JWT authentication
router.use(authenticateToken);

router.post("/upload", uploadMiddleware.any(), uploadDocuments);
router.post("/search", searchDocuments);
router.post("/chat", chatWithDocuments);
router.post("/chat/stream", chatWithDocumentsStream);
router.get("/", listDocuments);
router.get("/:id/parsed", getParsedDocument);
router.delete("/:id", deleteDocument);

export default router;
