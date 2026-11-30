export function groupTextLines(objects) {
  const rows = [];
  const candidates = objects.filter(object => object.type === 1 && object.textEditable &&
    object.horizontal && Number.isFinite(object.baseline));
  for (const object of candidates.sort((a, b) => b.baseline - a.baseline || a.x - b.x)) {
    let row = rows.find(candidate => Math.abs(candidate.baseline - object.baseline) <=
      Math.max(0.8, Math.min(candidate.size, object.size) * .15));
    if (!row) {
      row = { baseline: object.baseline, size: object.size, objects: [] };
      rows.push(row);
    }
    row.objects.push(object);
  }
  const lines = [];
  for (const row of rows) {
    let run = [];
    for (const object of row.objects.sort((a, b) => a.x - b.x)) {
      const previous = run.at(-1);
      const gap = previous ? object.x - (previous.x + previous.width) : 0;
      const size = previous ? Math.max(previous.size, object.size) : 0;
      if (previous && (gap < -size * .3 || gap > Math.max(3, size * .72))) {
        lines.push(join(run));
        run = [];
      }
      run.push(object);
    }
    if (run.length) lines.push(join(run));
  }
  const grouped = new Set(candidates.map(object => object.key));
  return [...objects.filter(object => !grouped.has(object.key)), ...lines].sort((a, b) => a.key - b.key);
}

function join(run) {
  const first = run[0];
  if (run.length === 1) return first;
  let text = first.text;
  for (let i = 1; i < run.length; i++) {
    const previous = run[i - 1], current = run[i];
    const gap = current.x - previous.x - previous.width;
    if (!/\s$/.test(text) && !/^\s/.test(current.text) &&
      gap > Math.max(0.8, Math.min(previous.size, current.size) * .21)) text += ' ';
    text += current.text;
  }
  const bottom = Math.min(...run.map(object => object.y));
  return { ...first, text: text.trim(), y: bottom,
    width: Math.max(...run.map(object => object.x + object.width)) - first.x,
    height: Math.max(...run.map(object => object.y + object.height)) - bottom,
    members: run.map(object => object.key) };
}
