// Checks supplied index references only; does not read or verify files in Drive.
export function classifyRelationships(references, index) {
  const valid = item => item && ['id', 'fileId', 'path'].every(key => typeof item[key] === 'string' && item[key].length > 0);
  if (!references || !valid(references.source) || !valid(references.wiki) ||
    !index || !Array.isArray(index.sources) || !Array.isArray(index.wikiPages)) return 'uncertain';

  const sources = index.sources.filter(item => item && item.id === references.source.id);
  const pages = index.wikiPages.filter(item => item && item.id === references.wiki.id);
  if (sources.length !== 1 || pages.length !== 1) return 'uncertain';
  const source = sources[0], wiki = pages[0];
  return source.sourceMarkdownFileId === references.source.fileId &&
    source.sourceMarkdownPath === references.source.path &&
    wiki.driveFileId === references.wiki.fileId && wiki.filePath === references.wiki.path &&
    Array.isArray(wiki.sourceIds) && wiki.sourceIds.includes(source.id) ? 'verified' : 'uncertain';
}
