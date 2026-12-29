import { extractWithQwen } from "./qwen.ts";
import { validateResume } from "@moyarich/resume/validate";
import { renderResumePdf } from "@moyarich/resume/create-pdf";

export async function generateResumePdf(input: unknown) {
  const profile = validateResume(input);
  return renderResumePdf(profile);
}

/** Dynamic import keeps resume extraction optional for JSON-only applicants. */
export async function parseResumeUpload(input: unknown) {
  const parser =
    input && typeof input === "object" && "parser" in input
      ? input.parser
      : "standard";
  if (parser !== "standard" && parser !== "qwen")
    throw new Error("Unknown resume parser.");

  const { decodeUpload, extractProfile, extractResumeText } =
    await import("@moyarich/resume");
  const upload = decodeUpload(input);
  const text = await extractResumeText(upload.buffer, upload.extension);
  const extracted = validateResume(
    parser === "qwen" ? await extractWithQwen(text) : extractProfile(text),
  );
  const profile = validateResume({
    ...extracted,
    source: { fileName: upload.fileName },
  });
  return {
    profile,
    preview: text,
    warnings: ["Review parsed fields before applying."],
  };
}
