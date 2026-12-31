import { describe, expect, test } from "bun:test";
import { ChatAttachmentError, detectAttachment } from "../../src/api/chat/attachments";
import { ApiError } from "../../src/api/workspace/errors";
import {
    decodeTaskAttachmentUploads,
    MAX_TASK_ATTACHMENT_UPLOAD_BASE64_CHARS,
    MAX_TASK_ATTACHMENT_UPLOAD_BYTES,
    MAX_TASK_ATTACHMENT_UPLOAD_TOTAL_BYTES,
    type TaskAttachmentUpload,
} from "../../src/api/workspace/task-assets";

const encoder = new TextEncoder();
const PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const PNG_BYTES = Uint8Array.from(atob(PNG_BASE64), (char) => char.charCodeAt(0));

function base64(text: string): string {
    return Buffer.from(encoder.encode(text)).toString("base64");
}

function upload(name: string, text: string, mimeType?: string): TaskAttachmentUpload {
    return {
        name,
        ...(mimeType ? { mimeType } : {}),
        dataBase64: base64(text),
    };
}

function expectInvalidInput(action: () => unknown, message?: string): ApiError {
    let caught: unknown;
    try {
        action();
    } catch (error) {
        caught = error;
    }
    expect(caught).toBeInstanceOf(ApiError);
    const error = caught as ApiError;
    expect(error.code).toBe("invalid_input");
    if (message !== undefined) expect(error.message).toBe(message);
    return error;
}

describe("task attachment upload decoding", () => {
    test("exports upload limits from one source of truth", () => {
        expect(MAX_TASK_ATTACHMENT_UPLOAD_BYTES).toBe(10 * 1024 * 1024);
        expect(MAX_TASK_ATTACHMENT_UPLOAD_TOTAL_BYTES).toBe(25 * 1024 * 1024);
        expect(MAX_TASK_ATTACHMENT_UPLOAD_BASE64_CHARS).toBe(
            Math.ceil(MAX_TASK_ATTACHMENT_UPLOAD_BYTES / 3) * 4,
        );
    });

    test("decodes a valid PNG upload from standard base64", () => {
        const decoded = decodeTaskAttachmentUploads([
            { name: "screenshot.png", mimeType: "image/png", dataBase64: PNG_BASE64 },
        ]);

        expect(decoded).toHaveLength(1);
        expect(decoded[0]?.name).toBe("screenshot.png");
        expect(decoded[0]?.mimeType).toBe("image/png");
        expect(Array.from(decoded[0]?.data ?? [])).toEqual(Array.from(PNG_BYTES));
    });

    test("classifies JSON, Markdown, TXT, CSV, and log text uploads", () => {
        const decoded = decodeTaskAttachmentUploads([
            upload("report.json", '{"status":"ok"}'),
            upload("notes.md", "# Notes", "text/markdown"),
            upload("readme.txt", "plain text", "text/plain"),
            upload("rows.csv", "name,value\nA,1\n"),
            upload("trace.log", "line one\n"),
        ]);

        expect(decoded.map((file) => file.mimeType)).toEqual([
            "application/json",
            "text/markdown",
            "text/plain",
            "text/csv",
            "text/plain",
        ]);

        expect(detectAttachment(encoder.encode('{"status":"ok"}'), "", "report.json", {
            allowStructuredText: true,
        })).toEqual({
            kind: "text",
            mimeType: "application/json",
            name: "report.json",
        });
        expect(detectAttachment(encoder.encode("name,value\nA,1\n"), "text/csv", "rows.csv", {
            allowStructuredText: true,
        }).mimeType).toBe("text/csv");

        // Chat's default strictness is unchanged: structured-only types stay rejected.
        expect(() => detectAttachment(encoder.encode("{}"), "application/json", "report.json"))
            .toThrow(ChatAttachmentError);
        expect(() => detectAttachment(encoder.encode("a,b"), "text/csv", "rows.csv"))
            .toThrow(ChatAttachmentError);
    });

    test("sanitizes uploaded filenames", () => {
        const decoded = decodeTaskAttachmentUploads([
            { name: "../../private/report.json", dataBase64: base64("{}") },
            { name: "a\u0000b\nc.csv", dataBase64: base64("x,y\n") },
        ]);

        expect(decoded.map((file) => file.name)).toEqual(["report.json", "a b c.csv"]);
    });

    test("rejects malformed standard base64", () => {
        for (const dataBase64 of [
            "iVBO Rw0=",
            "ab-_",
            "abc",
            "a===",
            "",
        ]) {
            expectInvalidInput(
                () => decodeTaskAttachmentUploads([{ name: "file.txt", dataBase64 }]),
                "That file is not valid base64.",
            );
        }
    });

    test("rejects an empty upload list and an empty file payload", () => {
        expectInvalidInput(
            () => decodeTaskAttachmentUploads([]),
            "Choose at least one file to upload.",
        );
        expectInvalidInput(
            () => decodeTaskAttachmentUploads([{ name: "empty.txt", dataBase64: "" }]),
            "That file is not valid base64.",
        );
        expect(() => detectAttachment(new Uint8Array(), "text/plain", "empty.txt", {
            allowStructuredText: true,
        })).toThrow(ChatAttachmentError);
    });

    test("rejects SVG uploads including XML SVG disguised as text", () => {
        for (const item of [
            { name: "icon.svg", mimeType: "text/plain", dataBase64: base64("<svg></svg>") },
            { name: "icon.txt", mimeType: "image/svg+xml", dataBase64: base64("<svg></svg>") },
            {
                name: "payload.txt",
                mimeType: "text/plain",
                dataBase64: base64('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>'),
            },
        ]) {
            expectInvalidInput(
                () => decodeTaskAttachmentUploads([item]),
                "SVG attachments are not supported.",
            );
        }
    });

    test("rejects declared MIME mismatches", () => {
        expectInvalidInput(
            () => decodeTaskAttachmentUploads([
                { name: "fake.pdf", mimeType: "application/pdf", dataBase64: PNG_BASE64 },
            ]),
            "The file does not match its declared type.",
        );
        expectInvalidInput(
            () => decodeTaskAttachmentUploads([
                { name: "fake.png", mimeType: "image/png", dataBase64: base64("plain text") },
            ]),
            "The file does not match its declared type.",
        );
    });

    test("rejects binary and zip uploads", () => {
        const zipBase64 = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]).toString("base64");
        const zipError = expectInvalidInput(
            () => decodeTaskAttachmentUploads([
                { name: "archive.zip", mimeType: "application/zip", dataBase64: zipBase64 },
            ]),
        );
        expect(zipError.message).toContain("PNG");
        expect(zipError.message).toContain("CSV");
        expect(zipError.message).toContain("JSON");

        expectInvalidInput(
            () => decodeTaskAttachmentUploads([
                {
                    name: "binary.log",
                    mimeType: "text/plain",
                    dataBase64: Buffer.from("bad\u0000text").toString("base64"),
                },
            ]),
        );
    });

    test("enforces the file count limit with defaults and overrides", () => {
        const file = upload("note.txt", "ok");
        const overridden = expectInvalidInput(
            () => decodeTaskAttachmentUploads([file, file, file], {
                maxFiles: 2,
                maxFileBytes: 100,
                maxTotalBytes: 1000,
            }),
            "A task can have at most 2 attachments.",
        );
        expect(overridden.code).toBe("invalid_input");

        const defaultCountError = expectInvalidInput(
            () => decodeTaskAttachmentUploads(Array.from({ length: 21 }, () => file)),
        );
        expect(defaultCountError.message).toContain("20");
        expect(defaultCountError.message).toContain("attachments");
    });

    test("enforces per-file and total byte limits with small overrides", () => {
        expectInvalidInput(
            () => decodeTaskAttachmentUploads([upload("big.txt", "12345678901")], {
                maxFiles: 20,
                maxFileBytes: 10,
                maxTotalBytes: 100,
            }),
            "That attachment is too large.",
        );

        expectInvalidInput(
            () => decodeTaskAttachmentUploads([
                upload("one.txt", "12345678"),
                upload("two.txt", "12345678"),
            ], {
                maxFiles: 20,
                maxFileBytes: 10,
                maxTotalBytes: 15,
            }),
            "The attachments are too large together.",
        );

        const withinBudget = decodeTaskAttachmentUploads([
            upload("one.txt", "1234567"),
            upload("two.txt", "12345678"),
        ], {
            maxFiles: 20,
            maxFileBytes: 10,
            maxTotalBytes: 15,
        });
        expect(withinBudget).toHaveLength(2);
    });
});
