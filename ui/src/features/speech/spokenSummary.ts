// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

const LIST_ITEM = /^(?:\d+[.)]|[-*+])[ \t]+(.*)$/;
const PRICE = /\$(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?/;

/** A product line as its name and price: "**Wavy Dress** — $69.99, cotton" becomes "Wavy Dress, $69.99". */
export const listItemSpoken = (item: string): string => {
  const bold = item.match(/\*\*([^*]+)\*\*/)?.[1];
  const name = (bold ?? item.split(/\s[—–-]\s|:|,/)[0]).trim();
  const price = item.match(PRICE)?.[0];
  return price && !name.includes(price) ? `${name}, ${price}` : name;
};

const joinItems = (items: string[]): string =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join("; ")}; and ${items[items.length - 1]}`;

/**
 * The reply as it should be heard: every sentence outside lists is kept, so a
 * caveat is never lost, but each list item shrinks to its name and price and
 * the detail lines indented beneath it are dropped. The screen shows the rest.
 */
export const spokenSummary = (markdown: string): string => {
  const paragraphs: string[] = [];
  let paragraph: string[] = [];
  let items: string[] = [];

  const endParagraph = () => {
    if (paragraph.length) paragraphs.push(paragraph.join(" "));
    paragraph = [];
  };
  const endList = () => {
    if (!items.length) return;
    const spoken = `${joinItems(items)}.`;
    const last = paragraphs[paragraphs.length - 1];
    if (last !== undefined && /:\s*$/.test(last)) {
      paragraphs[paragraphs.length - 1] = `${last} ${spoken}`;
    } else {
      paragraphs.push(spoken);
    }
    items = [];
  };

  for (const line of markdown.split("\n")) {
    const item = line.match(LIST_ITEM);
    if (item) {
      endParagraph();
      items.push(listItemSpoken(item[1]));
    } else if (items.length && /^\s+\S/.test(line)) {
      continue;
    } else if (!line.trim()) {
      endParagraph();
    } else {
      endList();
      paragraph.push(line.trim());
    }
  }
  endParagraph();
  endList();
  return paragraphs.join("\n\n");
};
