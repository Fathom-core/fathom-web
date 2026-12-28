// Only standalone commands at the beginning of a normal chat are recognized.
// This deliberately excludes URLs, shell paths and slash mentions in prose.
export const skillCommand = name => name.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '')
export const invokedSkill = text => text.match(/^\s*\/([a-z0-9][a-z0-9-]{0,39})(?=\s|$)/i)?.[1].toLowerCase()
export const skillQuery = text => text.match(/^\s*\/([a-z0-9-]{0,40})$/i)?.[1].toLowerCase()
