type TFunction = (key: string, options?: any) => string;

export function parseLineCode(raw?: string) {
    const text = (raw || '').replace(/^n\/a-/i, '');
    const match = text.match(/^(.+)_([12])$/);
    if (!match) return { code: text, direction: null };
    return { code: match[1], direction: match[2] === '1' ? 'outbound' : 'inbound' };
}

export function formatLineName(raw: string | undefined, t: TFunction) {
    const { code, direction } = parseLineCode(raw);
    return direction ? `${code} (${t(`lines.${direction}`)})` : code;
}
