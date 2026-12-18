'use strict';
// Pure helpers for the order rules kept in settings.json: orderRules: { ats: [[aboveId, belowId], ...], ets2: [...] }.
const readRules = (settings, game) => ((settings.orderRules || {})[game] || [])
  .filter((r) => Array.isArray(r) && r.length === 2 && typeof r[0] === 'string' && typeof r[1] === 'string' && r[0] !== r[1]);

const writeRules = (settings, game, rules) => ({ ...settings, orderRules: { ...(settings.orderRules || {}), [game]: rules } });

module.exports = { readRules, writeRules };
