/**
 * Several versions of one entry: the same name and kind printed more than once, such as a supplement's
 * original stat blocks followed by "Modified Adversaries" balanced for standard play (where some are
 * reprinted unchanged, so identical copies count as versions too). Each version is labelled with the section it appears in, so the review screen can ask which to
 * keep and imported copies of both stay distinguishable.
 */

const nameKey = entry => `${entry.kind}:${entry.name.trim().toLowerCase().replace(/\s+/g, ' ')}`;

/**
 * Find entries printed in several versions and label each version (`entry.version`).
 * @param {object[]} entries   Parsed entries (without the journal)
 * @param {{name: string, page: number}[]} sections   Journal pages: section titles and their first page
 * @returns {{kind: string, name: string, ids: string[]}[]}  One group per name with several versions
 */
export function findVersions(entries, sections = []) {
    const byName = new Map();
    for (const entry of entries) {
        // Weapons and armour of several tiers share a name and are told apart by their tier label already.
        if (entry.kind === 'journal' || entry.variantLabel) continue;
        const key = nameKey(entry);
        byName.set(key, [...(byName.get(key) ?? []), entry]);
    }
    const sorted = sections.toSorted((a, b) => a.page - b.page);
    const sectionOf = entry => sorted.findLast(s => s.page <= entry.page)?.name ?? null;
    const groups = [];
    for (const list of byName.values()) {
        if (list.length < 2) continue;
        // The section title tells versions apart when each one is in its own section, otherwise the page.
        const titles = list.map(sectionOf);
        const bySection = titles.every(Boolean) && new Set(titles).size === list.length;
        list.forEach((entry, i) => (entry.version = bySection ? titles[i] : `p. ${entry.page}`));
        groups.push({ kind: list[0].kind, name: list[0].name, ids: list.map(e => e.id) });
    }
    return groups;
}

/**
 * Version labels shared by several groups, in the order they first appear: offered as "keep only this
 * version" choices for all groups at once.
 * @param {{ids: string[]}[]} groups
 * @param {object[]} entries
 * @returns {string[]}
 */
export function sharedVersions(groups, entries) {
    const byId = new Map(entries.map(e => [e.id, e]));
    const counts = new Map();
    for (const group of groups) {
        for (const label of new Set(group.ids.map(id => byId.get(id)?.version))) counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return [...counts].filter(([label, n]) => label && n > 1).map(([label]) => label);
}

/**
 * Select one version of every group that has it, or all versions when `label` is null.
 * @param {{ids: string[]}[]} groups
 * @param {object[]} entries
 * @param {string|null} label
 */
export function keepVersion(groups, entries, label) {
    const byId = new Map(entries.map(e => [e.id, e]));
    for (const group of groups) {
        const list = group.ids.map(id => byId.get(id)).filter(Boolean);
        if (label !== null && !list.some(e => e.version === label)) continue;
        for (const entry of list) entry.selected = label === null || entry.version === label;
    }
}

/**
 * Names to import under: when several versions of one entry are imported, each gets its version label
 * ("The Gate Guardian (Modified Adversaries)") so they can be told apart in the world.
 * @param {object[]} selected   Entries about to be imported
 * @returns {object[]}  The entries, with copies renamed where needed
 */
export function nameVersions(selected) {
    const counts = new Map();
    for (const entry of selected) if (entry.version) counts.set(nameKey(entry), (counts.get(nameKey(entry)) ?? 0) + 1);
    return selected.map(entry =>
        entry.version && counts.get(nameKey(entry)) > 1 ? { ...entry, name: `${entry.name} (${entry.version})` } : entry
    );
}
