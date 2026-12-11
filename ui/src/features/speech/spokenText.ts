// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/** A markdown reply as plain sentences: no symbols, links, code or emoji read out. */
export const spokenText = (markdown: string): string =>
  markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/^[ \t]*(#{1,6}|>|[-*+]|\d+[.)])[ \t]+/gm, "")
    .replace(/[*_`~|]/g, "")
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, "")
    .replace(/\s*\n+\s*/g, (gap) => (gap.includes("\n\n") ? ". " : ", "))
    .replace(/([.!?:;,])\s*[.,]\s/g, "$1 ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,.]+|[\s,]+$/g, "")
    .trim();

/**
 * Sentence-sized pieces. Some browsers stop a single long utterance part way,
 * and short pieces let the shopper interrupt between sentences.
 */
export const speechChunks = (text: string, maxLength = 200): string[] => {
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if (current && current.length + sentence.length + 1 > maxLength) {
      chunks.push(current);
      current = "";
    }
    current = current ? `${current} ${sentence}` : sentence;
  }
  if (current) chunks.push(current);
  return chunks;
};
