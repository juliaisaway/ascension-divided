import fs from "node:fs/promises";
import path from "node:path";

const rootDir = process.cwd();
const cardsDir = path.join(rootDir, "data", "cards");
const keywordsDir = path.join(rootDir, "data", "keywords");
const outputDir = path.join(rootDir, "public", "api");
const outputFile = path.join(outputDir, "cards.json");

const FACTION_META = {
  enlightened: { label: "Enlightened", color: "#4f8df7" },
  lifebound: { label: "Lifebound", color: "#58b66b" },
  void: { label: "Void", color: "#7b4fd6" },
  mechana: { label: "Mechana", color: "#8b5e3c" },
  neutral: { label: "Neutral", color: "#ccc" },
  monster: { label: "Monster", color: "#ef4444" },
};

const CARD_TYPE_LABELS = {
  hero: "Hero",
  construct: "Construct",
  monster: "Monster",
};

function parseScalar(rawValue) {
  const value = rawValue.trim();

  if (!value) {
    return "";
  }

  if (value.startsWith("[") && value.endsWith("]")) {
    return value
      .slice(1, -1)
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
  }

  if (/^-?\d+$/.test(value)) {
    return Number(value);
  }

  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }

  return value;
}

function parseFrontmatter(frontmatterBlock) {
  return frontmatterBlock
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .reduce((accumulator, line) => {
      const separatorIndex = line.indexOf(":");

      if (separatorIndex === -1) {
        return accumulator;
      }

      const key = line.slice(0, separatorIndex).trim();
      const rawValue = line.slice(separatorIndex + 1);
      accumulator[key] = parseScalar(rawValue);
      return accumulator;
    }, {});
}

function normalizeKeyword(value) {
  return String(value)
    .replace(/[*_`]/g, "")
    .replace(/:+$/g, "")
    .trim()
    .toLowerCase();
}

function slugify(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function extractMarkdownTitleAndBody(markdown) {
  const trimmed = markdown.trim();
  const match = trimmed.match(/^#\s+(.+)\r?\n\r?\n([\s\S]+)$/);

  if (!match) {
    throw new Error(
      "Markdown must contain a level-1 heading followed by body text.",
    );
  }

  const [, title, body] = match;
  return { title: title.trim(), body: body.trim() };
}

function formatFaction(faction, cardType) {
  if (!faction && cardType === "monster") {
    return FACTION_META.monster;
  }

  return (
    FACTION_META[faction] ?? { label: faction ?? "Unknown", color: "#999999" }
  );
}

function getCostLabel(cardType) {
  return cardType === "monster" ? "Power" : "Runes";
}

async function collectMarkdownFiles(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const fullPath = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        return collectMarkdownFiles(fullPath);
      }

      return entry.isFile() && entry.name.endsWith(".md") ? [fullPath] : [];
    }),
  );

  return files.flat();
}

async function loadKeywordDefinitions() {
  try {
    const files = await collectMarkdownFiles(keywordsDir);
    const keywordEntries = await Promise.all(
      files.map(async (filePath) => {
        const raw = await fs.readFile(filePath, "utf8");

        if (!raw.trim()) {
          return null;
        }

        const { title, body } = extractMarkdownTitleAndBody(raw);
        return [
          normalizeKeyword(title),
          { keyword: title, reminderText: body },
        ];
      }),
    );

    return Object.fromEntries(keywordEntries.filter(Boolean));
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return {};
    }

    throw error;
  }
}

async function parseCard(filePath, keywordDefinitions) {
  const raw = await fs.readFile(filePath, "utf8");
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n\r?\n([\s\S]+)$/);

  if (!match) {
    return null;
  }

  const [, frontmatterBlock, markdownBody] = match;
  const frontmatter = parseFrontmatter(frontmatterBlock);
  const { title, body } = extractMarkdownTitleAndBody(markdownBody);
  const relativePath = path.relative(rootDir, filePath).replaceAll("\\", "/");
  const folderFaction = path.basename(path.dirname(filePath)).toLowerCase();
  const faction =
    (frontmatter.faction ??
      (folderFaction === "monster" ? null : folderFaction)) ||
    null;
  const cardType = String(frontmatter.cardType ?? "").toLowerCase();

  if (!cardType || !["hero", "construct", "monster"].includes(cardType)) {
    return null;
  }

  const rawKeywords = frontmatter.keyword ?? frontmatter.keywords;
  const normalizedKeywords = (
    Array.isArray(rawKeywords)
      ? rawKeywords
      : rawKeywords
        ? [rawKeywords]
        : []
  )
    .map((keyword) => normalizeKeyword(keyword))
    .filter(Boolean);

  const keywordDetails = normalizedKeywords.map((keyword) => {
    const definition = keywordDefinitions[keyword];

    return {
      keyword,
      reminderText: definition?.reminderText ?? null,
    };
  });

  const factionMeta = formatFaction(faction, cardType);

  return {
    id: slugify(title),
    slug: slugify(title),
    name: title,
    faction,
    factionLabel: factionMeta.label,
    factionColor: factionMeta.color,
    folder: folderFaction,
    cardType,
    cardTypeLabel:
      CARD_TYPE_LABELS[cardType] ?? frontmatter.cardType ?? "Unknown",
    cost: frontmatter.cost ?? null,
    costLabel: getCostLabel(cardType),
    honor: frontmatter.honor ?? null,
    copies: frontmatter.copies ?? null,
    keywords: normalizedKeywords,
    keywordDetails,
    rulesText: body,
    rawMarkdown: markdownBody.trim(),
    sourcePath: relativePath,
  };
}

function sortCards(cards) {
  return [...cards].sort((left, right) => {
    const factionOrder = {
      enlightened: 0,
      lifebound: 1,
      mechana: 2,
      void: 3,
      neutral: 4,
      monster: 5,
    };

    const typeOrder = {
      hero: 0,
      construct: 1,
      monster: 2,
    };

    const leftFaction = left.faction ?? "monster";
    const rightFaction = right.faction ?? "monster";
    const byFaction =
      (factionOrder[leftFaction] ?? 99) - (factionOrder[rightFaction] ?? 99);

    if (byFaction !== 0) {
      return byFaction;
    }

    const byType =
      (typeOrder[left.cardType] ?? 99) - (typeOrder[right.cardType] ?? 99);

    if (byType !== 0) {
      return byType;
    }

    const byCost =
      (left.cost ?? Number.MAX_SAFE_INTEGER) -
      (right.cost ?? Number.MAX_SAFE_INTEGER);

    if (byCost !== 0) {
      return byCost;
    }

    const byName = left.name.localeCompare(right.name);
    if (byName !== 0) {
      return byName;
    }

    return left.sourcePath.localeCompare(right.sourcePath);
  });
}

function buildSummary(cards) {
  const byFaction = cards.reduce((accumulator, card) => {
    const key = card.faction ?? "monster";
    accumulator[key] = (accumulator[key] ?? 0) + 1;
    return accumulator;
  }, {});

  const byType = cards.reduce((accumulator, card) => {
    accumulator[card.cardType] = (accumulator[card.cardType] ?? 0) + 1;
    return accumulator;
  }, {});

  return {
    total: cards.length,
    byFaction,
    byType,
  };
}

async function main() {
  const files = await collectMarkdownFiles(cardsDir);
  const keywordDefinitions = await loadKeywordDefinitions();
  const parsedCards = await Promise.all(
    files.map((filePath) => parseCard(filePath, keywordDefinitions)),
  );
  const cards = sortCards(parsedCards.filter(Boolean));

  await fs.mkdir(outputDir, { recursive: true });
  await fs.writeFile(
    outputFile,
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        summary: buildSummary(cards),
        cards,
      },
      null,
      2,
    )}\n`,
  );

  console.log(`Built ${cards.length} card records into public/api/cards.json`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
