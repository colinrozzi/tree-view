// tree.js: the tree's page (docs/TREE.md). For now a placeholder: it names the anchor from the
// address and says the tree is coming. The tree itself comes in later steps (TREE.md section 12).
const m = /\/tree\/([0-9a-f]{8,64})?$/.exec(location.pathname);
const status = document.getElementById('status');
status.textContent = m && m[1] ? 'anchor ' + m[1].slice(0, 8) : 'no anchor';
document.getElementById('plane').textContent = 'The tree is being built (experiment 0350).';
