import { Router } from "express";
import {
  chatWithDocuments,
  chatWithDocumentsStream,
  createChat,
  deleteChat,
  deleteChatHistory,
  deleteDocument,
  getChatHistory,
  getMessagesForChat,
  getParsedDocument,
  listChats,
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
router.get("/chat/history", getChatHistory);
router.delete("/chat/history", deleteChatHistory);
router.get("/chats", listChats);
router.post("/chats", createChat);
router.get("/chats/:chatId/messages", getMessagesForChat);
router.delete("/chats/:chatId", deleteChat);
router.get("/", listDocuments);
router.get("/:id/parsed", getParsedDocument);
router.delete("/:id", deleteDocument);

export default router;
