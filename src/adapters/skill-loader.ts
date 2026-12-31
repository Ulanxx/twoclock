import fs from "node:fs";
import path from "node:path";

export interface ParsedSkillDocument {
  name?: string;
  description?: string;
  body: string;
  isSkillMarkdown: boolean;
}

/** 解析普通 Prompt 文件或带 YAML Frontmatter 的 Claude Code / Agent SKILL.md */
export function parseSkillMarkdown(raw: string): ParsedSkillDocument {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { body: raw.trim(), isSkillMarkdown: false };
  }

  const frontmatter = match[1] ?? "";
  const body = (match[2] ?? "").trim();
  const nameMatch = frontmatter.match(/^name:\s*(.+)$/m);
  const descMatch = frontmatter.match(/^description:\s*(.+)$/m);
  const stripQuotes = (s?: string) => s?.trim().replace(/^["']|["']$/g, "");

  return {
    name: stripQuotes(nameMatch?.[1]),
    description: stripQuotes(descMatch?.[1]),
    body,
    isSkillMarkdown: true,
  };
}

/** 读取 Prompt 或 SKILL.md 文件并拼装为清晰的模型系统指令 */
export function loadPromptOrSkillFile(filePath: string, cwd?: string): {
  systemPrompt: string;
  parsed: ParsedSkillDocument;
} {
  const resolved = path.resolve(cwd ?? process.cwd(), filePath);
  const raw = fs.readFileSync(resolved, "utf8");
  const parsed = parseSkillMarkdown(raw);

  if (!parsed.isSkillMarkdown) {
    return { systemPrompt: parsed.body, parsed };
  }

  const headerLines: string[] = [];
  if (parsed.name) headerLines.push(`Active Skill: ${parsed.name}`);
  if (parsed.description) headerLines.push(`Skill Trigger / Scope: ${parsed.description}`);
  const systemPrompt =
    headerLines.length > 0
      ? `${headerLines.join("\n")}\n\nFollow these skill instructions strictly:\n\n${parsed.body}`
      : parsed.body;
  return { systemPrompt, parsed };
}
