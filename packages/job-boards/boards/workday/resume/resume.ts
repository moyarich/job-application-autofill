import type { Locator, Page } from "playwright";
import type { AutofillResult } from "../../../types.ts";
import { resumeFields } from "./selectors.ts";

// Workday clears the native picker after saving the file on its server.
export async function savedResume(upload: Locator, expected: string) {
  return upload.evaluate((input, filename) => {
    for (let node = input.parentElement; node; node = node.parentElement) {
      const text = node.innerText || "";
      const successes = text.match(/successfully uploaded/gi);
      if (!successes) continue;
      const lines = text.split(/\r?\n/).map((line) => line.trim());
      if (successes.length === 1 && lines.includes(filename)) return "matched";
      return "review";
    }
    return "empty";
  }, expected);
}

/** Restore an already-saved resume on a subsequent Workday upload step. */
export async function retryWorkdayResumeUpload(
  page: Page,
  resumeFile: string,
  resumeUploadUrls: string[],
): Promise<AutofillResult & { uploaded: boolean }> {
  if (resumeUploadUrls.includes(page.url())) {
    return { filled: [], missing: [], uploaded: false };
  }
  const upload = page.locator(resumeFields.upload).first();
  if (
    !(await upload.count()) ||
    (await upload.evaluate((node) => (node as HTMLInputElement).files?.length))
  ) {
    return { filled: [], missing: [], uploaded: false };
  }

  const saved = await savedResume(upload, resumeFile.split("/").pop()!);
  if (saved !== "empty")
    return {
      filled: saved === "matched" ? ["resume"] : [],
      missing: saved === "review" ? ["Confirm existing résumé attachment"] : [],
      uploaded: false,
    };
  try {
    await upload.setInputFiles(resumeFile, { timeout: 3000 });
    return { filled: ["resume"], missing: [], uploaded: true };
  } catch {
    return { filled: [], missing: ["resume attachment"], uploaded: false };
  }
}
