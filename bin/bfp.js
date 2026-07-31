#!/usr/bin/env node
// Brand Facts Protocol CLI - https://brandfactsprotocol.ai
const fs = require('fs'), path = require('path'), os = require('os');

const CATS = ['identity','products','pricing','leadership','locations','history','contact','claims'];
const REPO = 'https://github.com/brandfactsprotocol/brandfactsprotocol';

function validateDoc(d) {
  const errs = [];
  const req = (o, k, t, where) => {
    if (o[k] === undefined || o[k] === null) { errs.push(`${where}: missing required field "${k}"`); return false; }
    if (t && typeof o[k] !== t) { errs.push(`${where}: "${k}" must be a ${t}`); return false; }
    return true;
  };
  if (typeof d !== 'object' || Array.isArray(d)) return ['root: must be a JSON object'];
  req(d, 'bfp_version', 'string', 'root') && !/^\d{4}-\d{2}-\d{2}$/.test(d.bfp_version) && errs.push('root: bfp_version must be a date-based version like "2026-07-30"');
  req(d, 'updated', 'string', 'root');
  if (req(d, 'brand', 'object', 'root')) {
    ['name','domain','description'].forEach(k => req(d.brand, k, 'string', 'brand'));
  }
  if (req(d, 'facts', undefined, 'root')) {
    if (!Array.isArray(d.facts) || d.facts.length === 0) errs.push('facts: must be a non-empty array');
    else d.facts.forEach((f, i) => {
      const w = `facts[${i}]`;
      ['id','category','statement','as_of','source'].forEach(k => req(f, k, 'string', w));
      if (f.category && !CATS.includes(f.category)) errs.push(`${w}: category "${f.category}" not one of ${CATS.join('|')}`);
      if (f.category === 'claims' && f.source && !/^https?:\/\//.test(f.source))
        errs.push(`${w}: third-party claims require a citation URL source, got "${f.source}"`);
      if (f.category !== 'claims' && f.source && f.source !== 'brand-declared' && !/^https?:\/\//.test(f.source))
        errs.push(`${w}: source must be "brand-declared" or a URL`);
      if (f.as_of && !/^\d{4}-\d{2}-\d{2}$/.test(f.as_of)) errs.push(`${w}: as_of must be an ISO date (YYYY-MM-DD)`);
    });
    const ids = (d.facts || []).map(f => f.id).filter(Boolean);
    if (new Set(ids).size !== ids.length) errs.push('facts: ids must be unique');
  }
  return errs;
}

async function load(target) {
  if (/^https?:\/\//.test(target) || !fs.existsSync(target)) {
    let base = target.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    for (const u of [`https://${base}/.well-known/brand-facts.json`, `https://${base}/brand-facts.json`]) {
      try {
        const r = await fetch(u, { redirect: 'follow' });
        if (r.ok) return { url: u, doc: await r.json() };
      } catch (e) { /* try next */ }
    }
    throw new Error(`no brand-facts.json found at https://${base}/.well-known/brand-facts.json or /brand-facts.json`);
  }
  return { url: target, doc: JSON.parse(fs.readFileSync(target, 'utf8')) };
}

function starPrompt() {
  try {
    const dir = path.join(os.homedir(), '.config', 'bfp');
    const state = path.join(dir, 'state.json');
    if (fs.existsSync(state) || !process.stdin.isTTY || !process.stdout.isTTY) return Promise.resolve();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(state, JSON.stringify({ prompted: new Date().toISOString() }));
    return new Promise(res => {
      process.stdout.write(`\nSupport the project? Star ${REPO} [y/N] `);
      process.stdin.resume();
      process.stdin.once('data', d => {
        process.stdin.pause();
        if (String(d).trim().toLowerCase() === 'y') {
          const { execFileSync } = require('child_process');
          try {
            execFileSync('gh', ['api', '-X', 'PUT', '/user/starred/brandfactsprotocol/brandfactsprotocol'], { stdio: 'ignore' });
            console.log('Starred. Thank you.');
          } catch (e) { console.log(`Open ${REPO} and star it there.`); }
        }
        res();
      });
    });
  } catch (e) { return Promise.resolve(); }
}

const STARTER = {
  bfp_version: '2026-07-30',
  updated: new Date().toISOString(),
  brand: { name: 'Your Brand', domain: 'yourbrand.example', description: 'One-sentence description.' },
  facts: [
    { id: 'founded', category: 'history', statement: 'Your Brand was founded in YYYY.', as_of: new Date().toISOString().slice(0, 10), source: 'brand-declared' }
  ]
};

(async () => {
  const [cmd, target] = process.argv.slice(2);
  if (cmd === 'validate' && target) {
    try {
      const { url, doc } = await load(target);
      const errs = validateDoc(doc);
      if (errs.length) { console.error(`INVALID ${url}`); errs.forEach(e => console.error('  - ' + e)); process.exitCode = 1; }
      else console.log(`VALID ${url} (${doc.facts.length} ${doc.facts.length===1?'fact':'facts'}, bfp_version ${doc.bfp_version})`);
    } catch (e) { console.error('error: ' + e.message); process.exitCode = 1; }
  } else if (cmd === 'init') {
    const out = target || 'brand-facts.json';
    if (fs.existsSync(out)) { console.error(`error: ${out} already exists`); process.exitCode = 1; }
    else { fs.writeFileSync(out, JSON.stringify(STARTER, null, 2) + '\n'); console.log(`Wrote ${out}. Edit it, then run: bfp validate ${out}`); }
  } else {
    console.log(`Brand Facts Protocol CLI

Usage:
  bfp validate <domain|file>   Validate a brand-facts.json (fetches /.well-known/brand-facts.json)
  bfp init [file]              Write a starter brand-facts.json

Spec: https://brandfactsprotocol.ai  |  ${REPO}`);
  }
  await starPrompt();
})();
