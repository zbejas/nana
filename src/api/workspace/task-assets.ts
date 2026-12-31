import type { AttachmentKind } from "../../lib/attachments";
import { serverConfig } from "../../lib/config";
import { ChatAttachmentError, detectAttachment } from "../chat/attachments";
import { getFileToken } from "../export/auth";
import type { ToolContext } from "../pocketbase/client";
import { badRequest, notFound, upstream } from "./errors";
import {
    addTaskAttachments,
    getTask,
    MAX_TASK_ATTACHMENTS,
    type TaskAttachmentFile,
} from "./tasks";
import type { Surface, TaskAttachmentDto, TaskDto } from "./types";

/**
 * Task attachments are protected PocketBase files. MCP and typed REST callers
 * can inspect metadata through the workspace service; the bytes are fetched
 * with a short-lived file token for a record the caller can already read.
 *
 * Keep the response bounded: a 50 MB task file must not become a multi-megabyte
 * model payload. List still reports it; read refuses it with a clear message.
 */
const MAX_ASSET_BYTES = 10 * 1024 * 1024;
const ASSET_TIMEOUT_MS = 15_000;
const TOKEN_TIMEOUT_MS = 8_000;

export const MAX_TASK_ATTACHMENT_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_TASK_ATTACHMENT_UPLOAD_TOTAL_BYTES = 25 * 1024 * 1024;
export const MAX_TASK_ATTACHMENT_UPLOAD_BASE64_CHARS = Math.ceil(MAX_TASK_ATTACHMENT_UPLOAD_BYTES / 3) * 4;

const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export interface TaskAttachmentUpload {
    name: string;
    mimeType?: string;
    dataBase64: string;
}

export interface TaskAttachmentUploadLimits {
    maxFiles: number;
    maxFileBytes: number;
    maxTotalBytes: number;
}

export interface TaskAttachmentAsset extends TaskAttachmentDto {
    data: Uint8Array;
}

/**
 * Decode and validate base64 uploads from the MCP surface. Bytes still decide
 * the attachment kind and MIME type; names are sanitized by detectAttachment.
 */
export function decodeTaskAttachmentUploads(
    files: ReadonlyArray<TaskAttachmentUpload>,
    limits: Partial<TaskAttachmentUploadLimits> = {},
): TaskAttachmentFile[] {
    const maxFiles = limits.maxFiles ?? MAX_TASK_ATTACHMENTS;
    const maxFileBytes = limits.maxFileBytes ?? MAX_TASK_ATTACHMENT_UPLOAD_BYTES;
    const maxTotalBytes = limits.maxTotalBytes ?? MAX_TASK_ATTACHMENT_UPLOAD_TOTAL_BYTES;

    if (!Array.isArray(files) || files.length === 0) {
        throw badRequest("Choose at least one file to upload.");
    }
    if (files.length > maxFiles) {
        throw badRequest(`A task can have at most ${maxFiles} attachments.`);
    }

    const decoded: TaskAttachmentFile[] = [];
    let totalBytes = 0;

    for (const upload of files) {
        const encoded = upload.dataBase64;
        if (
            typeof encoded !== "string"
            || encoded.length === 0
            || encoded.length % 4 !== 0
            || !BASE64_PATTERN.test(encoded)
        ) {
            throw badRequest("That file is not valid base64.");
        }

        const bytes = new Uint8Array(Buffer.from(encoded, "base64"));
        if (bytes.byteLength === 0) {
            throw badRequest("The file is empty.");
        }
        if (bytes.byteLength > maxFileBytes) {
            throw badRequest("That attachment is too large.");
        }
        totalBytes += bytes.byteLength;
        if (totalBytes > maxTotalBytes) {
            throw badRequest("The attachments are too large together.");
        }

        let detected;
        try {
            detected = detectAttachment(bytes, upload.mimeType ?? "", upload.name, {
                allowStructuredText: true,
            });
        } catch (error) {
            if (error instanceof ChatAttachmentError) throw badRequest(error.message);
            throw error;
        }

        decoded.push({
            name: detected.name,
            mimeType: detected.mimeType,
            data: bytes,
        });
    }

    return decoded;
}

export async function uploadTaskAttachments(
    context: ToolContext,
    surface: Surface = "user",
    taskId: string,
    files: ReadonlyArray<TaskAttachmentUpload>,
): Promise<TaskDto> {
    const decoded = decodeTaskAttachmentUploads(files);
    return addTaskAttachments(context, surface, taskId, decoded);
}

export async function listTaskAttachments(
    context: ToolContext,
    surface: Surface = "user",
    taskId: string,
): Promise<TaskAttachmentDto[]> {
    const task = await getTask(context, surface, taskId);
    return task.attachments;
}

export async function readTaskAttachment(
    context: ToolContext,
    surface: Surface = "user",
    taskId: string,
    filename: string,
): Promise<TaskAttachmentAsset> {
    const task = await getTask(context, surface, taskId);
    const attachment = task.attachments.find((entry) => entry.filename === filename);
    if (!attachment) throw notFound();

    let fileToken: string;
    try {
        fileToken = await getFileToken(context.authHeader, AbortSignal.timeout(TOKEN_TIMEOUT_MS));
    } catch {
        throw upstream("The attachment service is unavailable right now.");
    }

    const url = `${serverConfig.pocketbaseUrl}/api/files/tasks/${encodeURIComponent(task.id)}/${encodeURIComponent(attachment.filename)}?token=${encodeURIComponent(fileToken)}`;
    let response: Response;
    try {
        response = await fetch(url, { signal: AbortSignal.timeout(ASSET_TIMEOUT_MS) });
    } catch {
        throw upstream("The attachment took too long to load.");
    }
    if (!response.ok) {
        if (response.status === 401 || response.status === 403 || response.status === 404) {
            throw notFound();
        }
        throw upstream("The attachment could not be loaded.");
    }

    const declaredLength = Number(response.headers.get("content-length") ?? 0);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_ASSET_BYTES) {
        throw badRequest("That attachment is too large to return through MCP.");
    }

    const data = new Uint8Array(await response.arrayBuffer());
    if (data.byteLength > MAX_ASSET_BYTES) {
        throw badRequest("That attachment is too large to return through MCP.");
    }

    // Bytes win over the extension. An image is only sent as an image when its
    // magic bytes match, and text must decode as UTF-8.
    let kind: AttachmentKind = attachment.kind;
    let mimeType = attachment.mimeType;
    try {
        const detected = detectAttachment(data, "", attachment.name, { allowStructuredText: true });
        kind = detected.kind;
        mimeType = detected.mimeType;
    } catch {
        // Unknown binary; the metadata extension still names it for the caller.
    }

    return {
        ...attachment,
        kind,
        mimeType,
        data,
    };
}
