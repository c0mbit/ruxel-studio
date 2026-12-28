export interface FuzzyMatchResult {
    readonly score: number;
    readonly indices: readonly number[];
}

export function fuzzyMatch(query: string, target: string): FuzzyMatchResult | null {
    const cleanQuery = query.trim().toLowerCase();
    if (cleanQuery.length === 0) {
        return { score: 0, indices: [] };
    }
    const lowerTarget = target.toLowerCase();

    if (lowerTarget === cleanQuery) {
        return {
            score: 1000,
            indices: Array.from({ length: cleanQuery.length }, (_, i) => i),
        };
    }

    const prefixIdx = lowerTarget.indexOf(cleanQuery);
    if (prefixIdx === 0) {
        return {
            score: 500 + cleanQuery.length * 10 - lowerTarget.length,
            indices: Array.from({ length: cleanQuery.length }, (_, i) => i),
        };
    }
    if (prefixIdx > 0) {
        return {
            score: 300 + cleanQuery.length * 8 - prefixIdx * 2 - lowerTarget.length,
            indices: Array.from({ length: cleanQuery.length }, (_, i) => prefixIdx + i),
        };
    }

    const indices: number[] = [];
    let qIdx = 0;
    let score = 0;
    let consecutive = 0;

    for (let tIdx = 0; tIdx < lowerTarget.length && qIdx < cleanQuery.length; tIdx++) {
        if (lowerTarget[tIdx] === cleanQuery[qIdx]) {
            indices.push(tIdx);
            consecutive += 1;
            const isWordBoundary =
                tIdx === 0 ||
                lowerTarget[tIdx - 1] === " " ||
                lowerTarget[tIdx - 1] === "_" ||
                lowerTarget[tIdx - 1] === "-";
            score += 10 + consecutive * 6 + (isWordBoundary ? 12 : 0);
            qIdx += 1;
        } else {
            consecutive = 0;
        }
    }

    if (qIdx !== cleanQuery.length) {
        return null;
    }

    return {
        score: score - lowerTarget.length,
        indices,
    };
}

export function rankFuzzyItems<T>(
    items: readonly T[],
    query: string,
    getText: (item: T) => string
): readonly { readonly item: T; readonly match: FuzzyMatchResult }[] {
    const cleanQuery = query.trim();
    if (cleanQuery.length === 0) {
        return items.map((item) => ({ item, match: { score: 0, indices: [] } }));
    }

    const matched: { readonly item: T; readonly match: FuzzyMatchResult }[] = [];
    for (const item of items) {
        const match = fuzzyMatch(cleanQuery, getText(item));
        if (match) {
            matched.push({ item, match });
        }
    }

    matched.sort((a, b) => b.match.score - a.match.score);
    return matched;
}
