const MOBILE_BREAKPOINT = 780;

const state = {
  cards: [],
  filteredCards: [],
  selectedId: null,
  isSheetOpen: false,
  filters: {
    search: "",
    faction: "all",
    cardType: "all"
  }
};

const elements = {
  stats: document.querySelector("#stats"),
  cardList: document.querySelector("#cardList"),
  detailsPanel: document.querySelector("#detailsPanel"),
  resultsCount: document.querySelector("#resultsCount"),
  searchInput: document.querySelector("#searchInput"),
  factionFilter: document.querySelector("#factionFilter"),
  typeFilter: document.querySelector("#typeFilter"),
  cardSheet: document.querySelector("#cardSheet"),
  sheetContent: document.querySelector("#sheetContent"),
  sheetBackdrop: document.querySelector("#sheetBackdrop"),
  sheetCloseButton: document.querySelector("#sheetCloseButton")
};

const INLINE_SYMBOLS = {
  H: {
    label: "Honor",
    src: "/images/honor.png"
  },
  P: {
    label: "Power",
    src: "/images/power.png"
  },
  R: {
    label: "Runes",
    src: "/images/rune.png"
  }
};

function isMobileLayout() {
  return window.innerWidth <= MOBILE_BREAKPOINT;
}

function sentenceCase(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function titleCaseKeyword(value) {
  return String(value)
    .split(/[-\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderInlineSymbols(text) {
  return text.replace(/\{([HPR])\}/g, (match, token) => {
    const symbol = INLINE_SYMBOLS[token];

    if (!symbol) {
      return match;
    }

    return `<span class="inline-symbol" role="img" aria-label="${symbol.label}" title="${symbol.label}"><img class="inline-symbol__image" src="${symbol.src}" alt="" aria-hidden="true" /></span>`;
  });
}

function renderInlineMarkdown(text) {
  let html = escapeHtml(text);

  html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/(^|[^*])\*(?!\s)([^*]+?)(?<!\s)\*/g, "$1<em>$2</em>");
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");

  return renderInlineSymbols(html);
}

function formatRichText(text) {
  const lines = String(text).split(/\r?\n/);
  const blocks = [];
  let paragraphLines = [];
  let listItems = [];

  const flushParagraph = () => {
    if (!paragraphLines.length) {
      return;
    }

    blocks.push(`<p>${renderInlineMarkdown(paragraphLines.join(" "))}</p>`);
    paragraphLines = [];
  };

  const flushList = () => {
    if (!listItems.length) {
      return;
    }

    blocks.push(`<ul>${listItems.map((item) => `<li>${renderInlineMarkdown(item)}</li>`).join("")}</ul>`);
    listItems = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }

    const listMatch = trimmed.match(/^[-*]\s+(.+)$/);

    if (listMatch) {
      flushParagraph();
      listItems.push(listMatch[1]);
      continue;
    }

    if (listItems.length && /^\s+/.test(line)) {
      listItems[listItems.length - 1] = `${listItems[listItems.length - 1]} ${trimmed}`;
      continue;
    }

    flushList();
    paragraphLines.push(trimmed);
  }

  flushParagraph();
  flushList();

  return blocks.join("");
}

function formatCount(value, singular, plural) {
  return `${value} ${value === 1 ? singular : plural}`;
}

function renderStats(summary) {
  const items = [
    `${summary.total} cards`,
    `${summary.byType.hero ?? 0} heroes`,
    `${summary.byType.construct ?? 0} constructs`,
    `${summary.byType.monster ?? 0} monsters`
  ];

  elements.stats.innerHTML = items.map((item) => `<span class="stat-chip">${item}</span>`).join("");
}

function fillSelect(selectElement, values, formatter) {
  const options = values
    .map((value) => `<option value="${value}">${formatter(value)}</option>`)
    .join("");

  selectElement.insertAdjacentHTML("beforeend", options);
}

function getSelectedCard() {
  return state.cards.find((card) => card.id === state.selectedId) ?? null;
}

function renderCardMarkup(selectedCard) {
  if (!selectedCard) {
    return `
      <div class="empty-state">
        <p>Select a card to view its details.</p>
      </div>
    `;
  }

  const keywordEntries = (selectedCard.keywordDetails ?? []).length
    ? selectedCard.keywordDetails
    : (selectedCard.keywords ?? []).map((keyword) => ({ keyword, reminderText: null }));

  const keywordMarkup = keywordEntries.length
    ? `
      <div class="detail-section">
        <h3>Keyword</h3>
        <div class="reminder-list">
          ${keywordEntries
            .map(
              (detail) => `
                <div class="reminder-item">
                  <strong>${escapeHtml(titleCaseKeyword(detail.keyword))}</strong>
                  ${detail.reminderText ? `<div class="reminder-text">${formatRichText(detail.reminderText)}</div>` : ""}
                </div>
              `
            )
            .join("")}
        </div>
      </div>
    `
    : "";

  const statItems = [
    `<li class="detail-stats__cost"><span>Cost:</span><strong>${selectedCard.cost} ${selectedCard.costLabel}</strong></li>`,
    `<li><span>Type:</span><strong>${selectedCard.cardTypeLabel}</strong></li>`,
    `<li><span>Copies:</span><strong>${selectedCard.copies}</strong></li>`
  ];

  if (selectedCard.honor !== null) {
    statItems.push(`<li><span>Honor:</span><strong>${selectedCard.honor}</strong></li>`);
  }

  const detailCostImage = selectedCard.cardType === "monster" ? "/images/power.png" : "/images/rune.png";

  return `
    <article class="card-detail" style="--card-accent: ${selectedCard.factionColor}; --detail-cost-image: url('${detailCostImage}')">
      <header class="card-detail__header">
        <div>
          <p class="detail-eyebrow">${selectedCard.factionLabel}</p>
          <h2>${selectedCard.name}</h2>
        </div>
        <div class="detail-cost">
          <strong>${selectedCard.cost}</strong>
          <span>${selectedCard.costLabel}</span>
        </div>
      </header>

      <ul class="detail-stats">
        ${statItems.join("")}
      </ul>

      <div class="detail-section">
        <h3>Rules Text</h3>
        <div class="rules-text">${formatRichText(selectedCard.rulesText)}</div>
      </div>

      ${keywordMarkup}
    </article>
  `;
}

function syncSheetVisibility() {
  const shouldOpen = isMobileLayout() && state.isSheetOpen && Boolean(getSelectedCard());

  elements.cardSheet.classList.toggle("is-open", shouldOpen);
  elements.cardSheet.setAttribute("aria-hidden", String(!shouldOpen));
  elements.sheetBackdrop.hidden = !shouldOpen;

}

function closeSheet() {
  state.isSheetOpen = false;
  syncSheetVisibility();
}

function openSheet() {
  const selectedCard = getSelectedCard();

  if (!selectedCard) {
    return;
  }

  elements.sheetContent.innerHTML = renderCardMarkup(selectedCard);
  state.isSheetOpen = true;
  syncSheetVisibility();
}

function renderCardList() {
  elements.resultsCount.textContent = formatCount(state.filteredCards.length, "result", "results");

  if (!state.filteredCards.length) {
    elements.cardList.innerHTML = `<div class="list-empty">No cards found.</div>`;
    return;
  }

  elements.cardList.innerHTML = state.filteredCards
    .map((card) => {
      const selectedClass = card.id === state.selectedId ? " is-selected" : "";

      return `
        <button class="card-row${selectedClass}" data-card-id="${card.id}" type="button">
          <span class="card-row__header">
            <strong>${card.name}</strong>
            <span class="cost-pill">${card.cost} ${card.costLabel}</span>
          </span>
          <span class="card-row__meta">
            <span>${card.cardTypeLabel}</span>
            <span>${card.factionLabel}</span>
          </span>
        </button>
      `;
    })
    .join("");
}

function renderDetails() {
  const selectedCard = getSelectedCard();
  const markup = renderCardMarkup(selectedCard);

  elements.detailsPanel.innerHTML = markup;
  elements.sheetContent.innerHTML = markup;

  if (!selectedCard) {
    closeSheet();
    return;
  }

  if (!isMobileLayout()) {
    closeSheet();
    return;
  }

  syncSheetVisibility();
}

function applyFilters() {
  const searchTerm = state.filters.search.trim().toLowerCase();

  state.filteredCards = state.cards.filter((card) => {
    const matchesFaction = state.filters.faction === "all" || (card.faction ?? "monster") === state.filters.faction;
    const matchesType = state.filters.cardType === "all" || card.cardType === state.filters.cardType;
    const haystack = [card.name, card.rulesText, card.keywords.join(" "), card.factionLabel, card.cardTypeLabel]
      .join(" ")
      .toLowerCase();
    const matchesSearch = !searchTerm || haystack.includes(searchTerm);

    return matchesFaction && matchesType && matchesSearch;
  });

  if (!state.filteredCards.some((card) => card.id === state.selectedId)) {
    state.selectedId = state.filteredCards[0]?.id ?? null;
    state.isSheetOpen = false;
  }

  renderCardList();
  renderDetails();
}

function attachEvents() {
  elements.searchInput.addEventListener("input", (event) => {
    state.filters.search = event.target.value;
    applyFilters();
  });

  elements.factionFilter.addEventListener("change", (event) => {
    state.filters.faction = event.target.value;
    applyFilters();
  });

  elements.typeFilter.addEventListener("change", (event) => {
    state.filters.cardType = event.target.value;
    applyFilters();
  });

  elements.cardList.addEventListener("click", (event) => {
    const row = event.target.closest("[data-card-id]");

    if (!row) {
      return;
    }

    state.selectedId = row.dataset.cardId;
    renderCardList();
    renderDetails();

    if (isMobileLayout()) {
      openSheet();
    }
  });

  elements.sheetCloseButton.addEventListener("click", () => {
    closeSheet();
  });

  elements.sheetBackdrop.addEventListener("click", () => {
    closeSheet();
  });

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeSheet();
    }
  });

  window.addEventListener("resize", () => {
    if (!isMobileLayout()) {
      closeSheet();
    } else {
      syncSheetVisibility();
    }
  });
}

async function init() {
  const response = await fetch("/api/cards.json");
  const payload = await response.json();

  state.cards = payload.cards;
  state.selectedId = payload.cards[0]?.id ?? null;

  renderStats(payload.summary);

  const factions = [...new Set(payload.cards.map((card) => card.faction).filter(Boolean))];
  const types = [...new Set(payload.cards.map((card) => card.cardType))];

  fillSelect(elements.factionFilter, factions, sentenceCase);
  fillSelect(elements.typeFilter, types, sentenceCase);

  attachEvents();
  applyFilters();
}

init().catch((error) => {
  console.error(error);
  elements.detailsPanel.innerHTML = `
    <div class="empty-state">
      <p>Failed to load the card database.</p>
    </div>
  `;
  elements.sheetContent.innerHTML = elements.detailsPanel.innerHTML;
});




