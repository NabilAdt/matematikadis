/* DiscreteLab — Vanilla JavaScript interaction layer */
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const STORAGE_KEY = 'discretelab-progress-v1';

const defaultProgress = {
  completed: {},
  scores: { graph: null, tree: null },
  history: [],
  lastSection: 'dashboard'
};
let progress = loadProgress();

function loadProgress() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const safe = raw && typeof raw === 'object' ? raw : {};
    return {
      ...defaultProgress,
      ...safe,
      completed: safe.completed && typeof safe.completed === 'object' && !Array.isArray(safe.completed) ? safe.completed : {},
      scores: { ...defaultProgress.scores, ...(safe.scores && typeof safe.scores === 'object' ? safe.scores : {}) },
      history: Array.isArray(safe.history) ? safe.history : [],
      lastSection: typeof safe.lastSection === 'string' ? safe.lastSection : 'dashboard'
    };
  } catch { return { ...defaultProgress, completed: {}, scores: { ...defaultProgress.scores }, history: [] }; }
}
function saveProgress() { localStorage.setItem(STORAGE_KEY, JSON.stringify(progress)); updateProgressUI(); }
function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message; toast.classList.add('show');
  clearTimeout(showToast.timer); showToast.timer = setTimeout(() => toast.classList.remove('show'), 2300);
}
function openTarget(target, smooth = true) {
  const node = document.getElementById(target);
  if (!node) return;
  const page = node.classList.contains('page-section') ? node : node.closest('.page-section');
  const pageId = page?.id || target;
  $$('.page-section').forEach(section => section.classList.toggle('active-section', section.id === pageId));
  $$('.nav-item').forEach(item => item.classList.toggle('active', item.dataset.section === pageId || (pageId === 'lab' && item.dataset.section === 'lab')));
  $$('.subnav button').forEach(item => item.classList.toggle('active', item.dataset.target === target));
  const title = page?.dataset.title || 'Learning space';
  $('#breadcrumbCurrent').textContent = title;
  progress.lastSection = pageId; history.replaceState(null, '', `#${target}`); saveProgress();
  if (pageId === 'lab' && target === 'lab') activateLab('lab-graph');
  if (node !== page) setTimeout(() => node.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' }), 20);
  else window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
  $('#sidebar')?.classList.remove('open');
}

function initNavigation() {
  $$('.nav-item').forEach(button => button.addEventListener('click', () => {
    const group = button.closest('.nav-group');
    if (group) group.classList.toggle('open');
    openTarget(button.dataset.section);
  }));
  $$('[data-target]').forEach(button => button.addEventListener('click', event => {
    const target = event.currentTarget.dataset.target;
    if (target === 'quiz-graph' || target === 'quiz-tree') {
      openTarget('quiz'); setTimeout(() => setQuiz(target.replace('quiz-', '')), 80); return;
    }
    if (target === 'lab-graph' || target === 'lab-tree') {
      openTarget('lab'); setTimeout(() => activateLab(target), 80); return;
    }
    openTarget(target);
  }));
  $('#menuToggle').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
  $('#sidebarClose').addEventListener('click', () => $('#sidebar').classList.remove('open'));
  $$('.content-tab').forEach(tab => tab.addEventListener('click', () => {
    $$('.content-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active'); document.getElementById(tab.dataset.target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  $$('.lab-tab').forEach(tab => tab.addEventListener('click', () => activateLab(tab.dataset.target)));
  window.addEventListener('hashchange', () => { const hash = location.hash.slice(1); if (hash) openTarget(hash, false); });
  const initial = location.hash.slice(1) || progress.lastSection || 'dashboard';
  openTarget(document.getElementById(initial) ? initial : 'dashboard', false);
}

const graphDefaults = {
  nodes: [
    { id: 1, label: '1', x: 150, y: 155 }, { id: 2, label: '2', x: 350, y: 85 },
    { id: 3, label: '3', x: 555, y: 145 }, { id: 4, label: '4', x: 440, y: 300 },
    { id: 5, label: '5', x: 210, y: 320 }
  ], edges: [[1, 2], [1, 3], [2, 4], [3, 4], [1, 5]]
};
let graphState = cloneGraph(graphDefaults);
let graphLabState = cloneGraph(graphDefaults);
let graphMode = 'select'; let graphLabMode = 'select'; let graphType = 'simple';
let graphSelectedNode = null; let graphLabSelectedNode = null; let graphPendingNode = null; let graphLabPendingNode = null;

function cloneGraph(graph) { return { nodes: graph.nodes.map(n => ({ ...n })), edges: graph.edges.map(e => [...e]) }; }
function graphDegree(graph, id) { return graph.edges.reduce((sum, edge) => sum + (edge[0] === id && edge[1] === id ? 2 : (edge[0] === id || edge[1] === id ? 1 : 0)), 0); }
function edgeKey(a, b) { return [a, b].sort((x, y) => x - y).join('-'); }
function graphSetEdges(graph) { return graph.edges.map(([a, b]) => `(${a},${b})`).join(', '); }
function graphAllowsLoop() { return graphType === 'pseudograph'; }
function graphAllowsParallel() { return graphType === 'multigraph' || graphType === 'pseudograph'; }
function createSvg(tag, attrs = {}) { const element = document.createElementNS('http://www.w3.org/2000/svg', tag); Object.entries(attrs).forEach(([key, value]) => element.setAttribute(key, value)); return element; }
function graphCoordinate(svg, event) {
  const point = svg.createSVGPoint(); point.x = event.clientX; point.y = event.clientY;
  const matrix = svg.getScreenCTM(); const local = point.matrixTransform(matrix.inverse());
  return { x: Math.max(35, Math.min(725, local.x)), y: Math.max(35, Math.min(345, local.y)) };
}
function renderGraph(svg, graph, context = 'editor') {
  if (!svg) return;
  svg.innerHTML = '';
  const isLab = context === 'lab'; const activeMode = isLab ? graphLabMode : graphMode;
  const pending = isLab ? graphLabPendingNode : graphPendingNode;
  graph.edges.forEach(([a, b], edgeIndex) => {
    const first = graph.nodes.find(node => node.id === a); const second = graph.nodes.find(node => node.id === b); if (!first || !second) return;
    if (a === b) {
      const loop = createSvg('path', { d: `M ${first.x - 13} ${first.y - 15} C ${first.x - 58} ${first.y - 65}, ${first.x + 58} ${first.y - 65}, ${first.x + 13} ${first.y - 15}`, class: 'edge loop-edge' });
      svg.appendChild(loop); return;
    }
    const parallelIndex = graph.edges.slice(0, edgeIndex).filter(edge => edgeKey(edge[0], edge[1]) === edgeKey(a, b)).length;
    const dx = second.x - first.x; const dy = second.y - first.y; const length = Math.max(1, Math.hypot(dx, dy)); const offset = parallelIndex ? (parallelIndex % 2 ? 9 : -9) : 0;
    if (offset) {
      const nx = -dy / length * offset; const ny = dx / length * offset;
      const path = createSvg('path', { d: `M ${first.x + nx} ${first.y + ny} Q ${(first.x + second.x) / 2 + nx * 2} ${(first.y + second.y) / 2 + ny * 2} ${second.x + nx} ${second.y + ny}`, class: 'edge parallel-edge' }); svg.appendChild(path);
    } else svg.appendChild(createSvg('line', { x1: first.x, y1: first.y, x2: second.x, y2: second.y, class: 'edge' }));
  });
  graph.nodes.forEach(node => {
    const group = createSvg('g', { class: 'graph-node', 'data-id': node.id });
    const circle = createSvg('circle', { cx: node.x, cy: node.y, r: 24, class: `node ${((isLab ? graphLabSelectedNode : graphSelectedNode) === node.id) ? 'selected' : ''} ${pending === node.id ? 'endpoint' : ''}` });
    const text = createSvg('text', { x: node.x, y: node.y + 1, class: 'node-text' }); text.textContent = node.label;
    const label = createSvg('text', { x: node.x, y: node.y + 39, class: 'node-label' }); label.textContent = `d(${node.label}) = ${graphDegree(graph, node.id)}`;
    group.append(circle, text, label); svg.appendChild(group);
    let start = null; let moved = false;
    group.addEventListener('pointerdown', event => {
      event.stopPropagation();
      if (activeMode !== 'select') { graphNodeClick(node.id, context); return; }
      start = { x: event.clientX, y: event.clientY }; moved = false; group.setPointerCapture?.(event.pointerId);
      const move = moveEvent => {
        if (!start) return; const dx = moveEvent.clientX - start.x; const dy = moveEvent.clientY - start.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
        const pos = graphCoordinate(svg, moveEvent); node.x = pos.x; node.y = pos.y; renderGraph(svg, graph, context);
        if (context === 'lab') updateGraphLabInfo(); else updateGraphEditorInfo();
      };
      const up = () => { if (start && !moved) graphNodeClick(node.id, context); start = null; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up, { once: true });
    });
    group.addEventListener('click', event => event.stopPropagation());
  });
  svg.onclick = event => {
    if (event.target !== svg) return;
    if (activeMode === 'add-node') { const pos = graphCoordinate(svg, event); const next = Math.max(...graph.nodes.map(n => n.id), 0) + 1; graph.nodes.push({ id: next, label: String(next), x: pos.x, y: pos.y }); renderGraph(svg, graph, context); context === 'lab' ? updateGraphLabInfo() : updateGraphEditorInfo(); showToast(`Simpul ${next} ditambahkan`); }
  };
}
function graphNodeClick(id, context) {
  const isLab = context === 'lab'; const mode = isLab ? graphLabMode : graphMode; const graph = isLab ? graphLabState : graphState;
  if (mode === 'add-edge') {
    if ((isLab ? graphLabPendingNode : graphPendingNode) === null) { if (isLab) graphLabPendingNode = id; else graphPendingNode = id; }
    else {
      const first = isLab ? graphLabPendingNode : graphPendingNode;
      const isLoop = first === id;
      const duplicate = graph.edges.some(edge => edgeKey(edge[0], edge[1]) === edgeKey(first, id));
      if (isLoop && !graphAllowsLoop()) showToast('Loop hanya tersedia pada graf semu');
      else if (duplicate && !graphAllowsParallel()) showToast('Graf sederhana tidak boleh memiliki sisi ganda');
      else { graph.edges.push([first, id]); showToast(`${isLoop ? 'Loop' : 'Sisi'} (${first},${id}) ditambahkan`); }
      if (isLab) graphLabPendingNode = null; else graphPendingNode = null;
    }
  } else if (mode === 'delete-edge') {
    if ((isLab ? graphLabPendingNode : graphPendingNode) === null) { if (isLab) graphLabPendingNode = id; else graphPendingNode = id; }
    else if ((isLab ? graphLabPendingNode : graphPendingNode) !== id) {
      const first = isLab ? graphLabPendingNode : graphPendingNode;
      const index = graph.edges.findIndex(edge => edgeKey(edge[0], edge[1]) === edgeKey(first, id));
      if (index >= 0) { graph.edges.splice(index, 1); showToast(`Sisi (${first},${id}) dihapus`); } else showToast('Sisi tersebut tidak ditemukan');
      if (isLab) graphLabPendingNode = null; else graphPendingNode = null;
    }
  } else if (mode === 'delete-node') {
    graph.nodes = graph.nodes.filter(node => node.id !== id);
    graph.edges = graph.edges.filter(edge => edge[0] !== id && edge[1] !== id);
    if (isLab) graphLabSelectedNode = null; else graphSelectedNode = null;
    showToast(`Simpul ${id} dan sisi terkait dihapus`);
  } else { if (isLab) graphLabSelectedNode = id; else graphSelectedNode = id; }
  isLab ? (renderGraph($('#labGraphCanvas'), graphLabState, 'lab'), updateGraphLabInfo()) : (renderGraph($('#graphCanvas'), graphState), updateGraphEditorInfo());
}
function setGraphMode(mode, context = 'editor') {
  if (context === 'lab') { graphLabMode = mode; graphLabPendingNode = null; $$('#lab-graph [data-lab-graph-mode]').forEach(btn => btn.classList.toggle('active', btn.dataset.labGraphMode === mode)); $('#labGraphCanvas').style.cursor = mode === 'add-node' ? 'crosshair' : 'default'; }
  else { graphMode = mode; graphPendingNode = null; $$('[data-graph-mode]').forEach(btn => btn.classList.toggle('active', btn.dataset.graphMode === mode)); $('#graphCanvas').style.cursor = mode === 'add-node' ? 'crosshair' : 'default'; $('#graphModeHint').textContent = mode === 'select' ? 'Pilih aksi untuk mulai' : mode === 'add-node' ? 'Klik area kosong untuk menambah simpul' : mode === 'delete-node' ? 'Klik simpul untuk menghapusnya' : 'Klik dua simpul untuk membuat perubahan'; }
  context === 'lab' ? renderGraph($('#labGraphCanvas'), graphLabState, 'lab') : renderGraph($('#graphCanvas'), graphState);
}
function resetGraph(context = 'editor') { if (context === 'lab') { graphLabState = cloneGraph(graphDefaults); graphLabSelectedNode = null; graphLabPendingNode = null; setGraphMode('select', 'lab'); updateGraphLabInfo(); showToast('Diagram graf lab direset'); } else { graphState = cloneGraph(graphDefaults); graphSelectedNode = null; graphPendingNode = null; setGraphMode('select'); updateGraphEditorInfo(); showToast('Representasi graf direset'); } }
function graphInfo(graph, targetPrefix = '') {
  const nodeCount = graph.nodes.length; const edgeCount = graph.edges.length; const isolated = graph.nodes.filter(node => graphDegree(graph, node.id) === 0).length;
  const nodesText = `V = {${graph.nodes.map(n => n.label).join(', ')}}`; const edgesText = `E = {${graphSetEdges(graph)}}`;
  const degrees = graph.nodes.map(node => `<div class="degree-item"><span>d(${node.label})</span><b>${graphDegree(graph, node.id)}</b></div>`).join('');
  return { nodeCount, edgeCount, isolated, nodesText, edgesText, degrees };
}
function updateGraphEditorInfo() {
  const info = graphInfo(graphState); $('#graphNodeCount').textContent = info.nodeCount; $('#graphEdgeCount').textContent = info.edgeCount; $('#graphVertices').textContent = info.nodesText; $('#graphEdges').textContent = info.edgesText; $('#graphDegrees').innerHTML = info.degrees || '<span class="muted">Belum ada simpul</span>'; $('#graphStructureStatus').innerHTML = `<span></span> ${info.isolated ? `${info.isolated} simpul terpencil terdeteksi` : 'Semua simpul memiliki koneksi'}`;
}
function updateGraphLabInfo() {
  const info = graphInfo(graphLabState); $('#labGraphNodeCount').textContent = info.nodeCount; $('#labGraphEdgeCount').textContent = info.edgeCount; $('#labGraphIsolated').textContent = info.isolated; $('#labGraphVertices').textContent = info.nodesText; $('#labGraphEdges').textContent = info.edgesText; $('#labGraphDegrees').innerHTML = info.degrees || '<span class="muted">Belum ada simpul</span>';
  const diagnosis = $('#labGraphDiagnosis'); diagnosis.className = 'diagnosis ' + (info.isolated ? 'warn' : 'success'); const typeLabel = graphType === 'simple' ? 'Graf sederhana' : graphType === 'multigraph' ? 'Graf ganda' : 'Graf semu'; diagnosis.textContent = info.isolated ? `${typeLabel}: ${info.isolated} simpul belum memiliki sisi.` : `${typeLabel}: loop ${graphAllowsLoop() ? 'diizinkan' : 'tidak diizinkan'}, sisi ganda ${graphAllowsParallel() ? 'diizinkan' : 'tidak diizinkan'}.`;
}
function initGraphEditors() {
  $$('[data-graph-mode]').forEach(button => button.addEventListener('click', () => setGraphMode(button.dataset.graphMode)));
  $$('[data-lab-graph-mode]').forEach(button => button.addEventListener('click', () => setGraphMode(button.dataset.labGraphMode, 'lab')));
  $$('[data-graph-reset]').forEach(button => button.addEventListener('click', () => resetGraph()));
  $$('[data-lab-graph-reset]').forEach(button => button.addEventListener('click', () => resetGraph('lab')));
  $('#graphTypeSelect')?.addEventListener('change', event => { graphType = event.target.value; graphLabState = cloneGraph(graphDefaults); setGraphMode('select', 'lab'); updateGraphLabInfo(); showToast(`Mode ${event.target.options[event.target.selectedIndex].text} aktif`); });
  renderGraph($('#graphCanvas'), graphState); updateGraphEditorInfo(); renderGraph($('#labGraphCanvas'), graphLabState, 'lab'); updateGraphLabInfo();
}

let treeState = { nodes: [{ id: 1, label: 'R', parent: null, side: null }, { id: 2, label: 'A', parent: 1, side: 'left' }, { id: 3, label: 'B', parent: 1, side: 'right' }, { id: 4, label: 'C', parent: 2, side: 'left' }] };
let treeSelected = 1;
let treePositions = new Map();
function treeEdges() { return treeState.nodes.filter(n => n.parent !== null).map(n => [n.parent, n.id, n.side]); }
function treeLayout() {
  const positions = new Map(); const children = id => treeState.nodes.filter(n => n.parent === id); const roots = treeState.nodes.filter(n => n.parent === null); let cursor = 0;
  function walk(id, depth, visited = new Set()) { if (visited.has(id)) return; visited.add(id); const kids = children(id).sort((a, b) => (a.side === 'left' ? -1 : 1) - (b.side === 'left' ? -1 : 1)); if (!kids.length) { positions.set(id, { x: 90 + cursor * 105, y: 75 + depth * 105 }); cursor++; return; } kids.forEach(kid => walk(kid.id, depth + 1, new Set(visited))); const childPositions = kids.map(k => positions.get(k.id)).filter(Boolean); positions.set(id, { x: childPositions.reduce((sum, item) => sum + item.x, 0) / childPositions.length, y: 75 + depth * 105 }); }
  roots.forEach(root => walk(root.id, 0)); treeState.nodes.forEach(node => { if (!positions.has(node.id)) { positions.set(node.id, { x: 90 + cursor * 105, y: 75 + (node.parent ? 180 : 75) }); cursor++; } }); positions.forEach((pos, id) => { if (treePositions.has(id)) positions.set(id, treePositions.get(id)); else treePositions.set(id, pos); }); return positions;
}
function renderTree() {
  const svg = $('#labTreeCanvas'); if (!svg) return; svg.innerHTML = ''; const positions = treeLayout();
  treeEdges().forEach(([parent, child, side]) => { const a = positions.get(parent); const b = positions.get(child); if (!a || !b) return; svg.appendChild(createSvg('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: `tree-edge ${side}` })); });
  treeState.nodes.forEach(node => { const pos = positions.get(node.id); const group = createSvg('g', { class: 'tree-node-group' }); const circle = createSvg('circle', { cx: pos.x, cy: pos.y, r: 26, class: `tree-node ${treeSelected === node.id ? 'selected' : ''}` }); const text = createSvg('text', { x: pos.x, y: pos.y + 1, class: 'tree-node-text' }); text.textContent = node.label; const sub = createSvg('text', { x: pos.x, y: pos.y + 41, class: 'tree-node-sub' }); sub.textContent = node.parent === null ? 'root' : `${node.side} child`; group.append(circle, text, sub);
    let dragStart = null; let dragged = false;
    group.addEventListener('pointerdown', event => { event.stopPropagation(); treeSelected = node.id; dragStart = { x: event.clientX, y: event.clientY }; dragged = false; group.setPointerCapture?.(event.pointerId); const move = moveEvent => { if (!dragStart) return; const dx = moveEvent.clientX - dragStart.x; const dy = moveEvent.clientY - dragStart.y; if (Math.abs(dx) + Math.abs(dy) > 3) dragged = true; const point = graphCoordinate(svg, moveEvent); treePositions.set(node.id, { x: point.x, y: point.y }); renderTree(); }; const up = () => { dragStart = null; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); updateTreeControls(); }; window.addEventListener('pointermove', move); window.addEventListener('pointerup', up, { once: true }); });
    group.addEventListener('click', event => { event.stopPropagation(); treeSelected = node.id; if (!dragged) updateTreeControls(); });
    svg.appendChild(group);
  });
}
function treeDepth(nodeId, seen = new Set()) { const node = treeState.nodes.find(item => item.id === nodeId); if (!node || node.parent === null || seen.has(nodeId)) return 0; seen.add(nodeId); return 1 + treeDepth(node.parent, seen); }
function validateTree() {
  const nodes = treeState.nodes; const roots = nodes.filter(node => node.parent === null); const edges = treeEdges();
  const sideConflict = nodes.some(node => node.parent !== null && nodes.filter(other => other.parent === node.parent && other.side === node.side).length > 1);
  let hasCycle = false;
  nodes.forEach(node => { const visited = new Set(); let current = node; while (current && current.parent !== null) { if (visited.has(current.id)) { hasCycle = true; break; } visited.add(current.id); current = nodes.find(item => item.id === current.parent); if (!current) break; } });
  const connected = roots.length === 1 && nodes.every(node => { let current = node; const seen = new Set(); while (current && current.parent !== null && !seen.has(current.id)) { seen.add(current.id); current = nodes.find(item => item.id === current.parent); } return current?.id === roots[0]?.id; });
  const valid = nodes.length > 0 && roots.length === 1 && !hasCycle && connected && edges.length === nodes.length - 1 && !sideConflict;
  let message = 'Struktur memenuhi sifat pohon: terhubung, tanpa sirkuit, dan m = n − 1.';
  if (!nodes.length) message = 'Tambahkan minimal satu simpul untuk mulai.';
  else if (hasCycle) message = 'Ditemukan sirkuit. Ubah relasi parent-child agar tidak kembali ke simpul sebelumnya.';
  else if (roots.length !== 1 || !connected) message = 'Struktur belum terhubung. Pastikan hanya ada satu root dan semua simpul memiliki jalur ke root.';
  else if (sideConflict) message = 'Satu parent tidak boleh memiliki dua child pada posisi left/right yang sama.';
  return { valid, message, roots: roots.length, edges: edges.length, height: nodes.length ? Math.max(...nodes.map(node => treeDepth(node.id))) + 1 : 0 };
}
function updateTreeControls() {
  const parentSelect = $('#treeParentSelect'); const childSelect = $('#treeChildSelect');
  const options = treeState.nodes.map(node => `<option value="${node.id}">${node.label} · simpul ${node.id}</option>`).join('');
  parentSelect.innerHTML = options || '<option value="">Belum ada simpul</option>'; childSelect.innerHTML = options || '<option value="">Belum ada simpul</option>';
  if (treeState.nodes.some(node => node.id === treeSelected)) childSelect.value = String(treeSelected);
  const validation = validateTree(); $('#labTreeNodeCount').textContent = treeState.nodes.length; $('#labTreeEdgeCount').textContent = validation.edges; $('#labTreeHeight').textContent = validation.height;
  const box = $('#treeValidation'); box.classList.toggle('invalid', !validation.valid && treeState.nodes.length > 0); box.innerHTML = `<span class="validation-icon">${validation.valid ? '✓' : '!'}</span><div><b>Validator pohon</b><p>${validation.message}</p></div>`;
  $('#treeActionHint').textContent = treeState.nodes.length ? 'Klik node untuk memilih' : 'Tambahkan node untuk memulai';
}
function addTreeChild(side) { const parent = treeState.nodes.find(node => node.id === treeSelected); if (!parent) { showToast('Pilih parent terlebih dahulu'); return; } if (treeState.nodes.some(node => node.parent === parent.id && node.side === side)) { showToast(`Parent ${parent.label} sudah memiliki ${side} child`); return; } const id = Math.max(...treeState.nodes.map(node => node.id), 0) + 1; const label = String.fromCharCode(64 + ((id - 1) % 26) + 1); treeState.nodes.push({ id, label, parent: parent.id, side }); treePositions.delete(id); treeSelected = id; renderTree(); updateTreeControls(); showToast(`${label} menjadi ${side} child dari ${parent.label}`); }
function makeSelectedRoot() { const node = treeState.nodes.find(item => item.id === treeSelected); if (!node) return; node.parent = null; node.side = null; renderTree(); updateTreeControls(); showToast(`${node.label} dijadikan root`); }
function disconnectSelected() { const node = treeState.nodes.find(item => item.id === treeSelected); if (!node || node.parent === null) { showToast('Simpul ini sudah menjadi root'); return; } node.parent = null; node.side = null; renderTree(); updateTreeControls(); showToast(`${node.label} dipisahkan menjadi root baru`); }
function addTreeNode() {
  const id = Math.max(...treeState.nodes.map(node => node.id), 0) + 1; const labels = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'; const label = labels[(id - 1) % labels.length]; treeState.nodes.push({ id, label, parent: null, side: null }); treeSelected = id; renderTree(); updateTreeControls(); showToast(`Simpul ${label} ditambahkan`);
}
function connectTree() {
  const parentId = Number($('#treeParentSelect').value); const childId = Number($('#treeChildSelect').value); const side = $('#treeSideSelect').value; const parent = treeState.nodes.find(node => node.id === parentId); const child = treeState.nodes.find(node => node.id === childId);
  if (!parent || !child || parentId === childId) { showToast('Pilih parent dan child yang berbeda'); return; }
  const occupied = treeState.nodes.find(node => node.parent === parentId && node.side === side && node.id !== childId); if (occupied) { showToast(`Parent ${parent.label} sudah memiliki ${side} child`); return; }
  child.parent = parentId; child.side = side; treeSelected = childId; renderTree(); updateTreeControls(); showToast(`${parent.label} → ${child.label} terhubung sebagai ${side} child`);
}
function deleteTreeNode() {
  if (!treeState.nodes.length || treeSelected === null) { showToast('Belum ada simpul yang dipilih'); return; }
  const removed = treeState.nodes.find(node => node.id === treeSelected); treeState.nodes = treeState.nodes.filter(node => node.id !== treeSelected); treeState.nodes.forEach(node => { if (node.parent === treeSelected) { node.parent = null; node.side = null; } }); treeSelected = treeState.nodes[0]?.id || null; renderTree(); updateTreeControls(); showToast(removed ? `Simpul ${removed.label} dihapus` : 'Simpul dihapus');
}
function resetTree() { treePositions.clear(); treeState = { nodes: [{ id: 1, label: 'R', parent: null, side: null }, { id: 2, label: 'A', parent: 1, side: 'left' }, { id: 3, label: 'B', parent: 1, side: 'right' }, { id: 4, label: 'C', parent: 2, side: 'left' }] }; treeSelected = 1; renderTree(); updateTreeControls(); showToast('Struktur pohon direset'); }
function initTreeLab() { $('[data-tree-add]').addEventListener('click', addTreeNode); $$('[data-tree-add-child]').forEach(button => button.addEventListener('click', () => addTreeChild(button.dataset.treeAddChild))); $('[data-tree-root]').addEventListener('click', makeSelectedRoot); $('[data-tree-disconnect]').addEventListener('click', disconnectSelected); $('[data-tree-connect]').addEventListener('click', connectTree); $('[data-tree-delete]').addEventListener('click', deleteTreeNode); $('[data-lab-tree-reset]').addEventListener('click', resetTree); renderTree(); updateTreeControls(); }

function drawBinaryExpression(expression = 'xy') {
  const svg = $('#binaryExpressionSvg'); if (!svg) return; svg.innerHTML = '';
  const nodes = expression === 'xy' ? [{ id: 'root', label: '/', x: 215, y: 55, type: 'operator' }, { id: 'x', label: 'x', x: 130, y: 170, type: 'operand' }, { id: 'y', label: 'y', x: 300, y: 170, type: 'operand' }] : [{ id: 'root', label: '/', x: 215, y: 44, type: 'operator' }, { id: 'x', label: 'x', x: 112, y: 158, type: 'operand' }, { id: 'plus', label: '+', x: 300, y: 158, type: 'operator' }, { id: 'y', label: 'y', x: 260, y: 224, type: 'operand' }, { id: 'z', label: 'z', x: 345, y: 224, type: 'operand' }];
  const edges = expression === 'xy' ? [['root', 'x'], ['root', 'y']] : [['root', 'x'], ['root', 'plus'], ['plus', 'y'], ['plus', 'z']];
  edges.forEach(([from, to]) => { const a = nodes.find(node => node.id === from); const b = nodes.find(node => node.id === to); svg.appendChild(createSvg('line', { x1: a.x, y1: a.y + 16, x2: b.x, y2: b.y - 16, class: 'binary-edge' })); });
  nodes.forEach(node => { const shape = createSvg('rect', { x: node.x - 21, y: node.y - 16, width: 42, height: 32, rx: 9, class: `binary-node ${node.type}` }); const text = createSvg('text', { x: node.x, y: node.y + 1, class: 'binary-svg-label' }); text.textContent = node.label; svg.append(shape, text); });
}
function initBinary() { $$('.expression-button').forEach(button => button.addEventListener('click', () => { $$('.expression-button').forEach(item => item.classList.remove('active')); button.classList.add('active'); drawBinaryExpression(button.dataset.expression); })); drawBinaryExpression(); }

const quizData = {
  graph: [
    { difficulty: 'Mudah', q: 'Dalam notasi G(V,E), apa yang direpresentasikan oleh himpunan V?', choices: ['Sisi yang menghubungkan simpul', 'Simpul atau vertex dalam graf', 'Jumlah derajat semua simpul', 'Sirkuit pada graf'], answer: 1, explanation: 'V adalah himpunan berhingga dan tidak kosong yang berisi simpul (vertices atau nodes).'},
    { difficulty: 'Mudah', q: 'Jika V = {1,2,3,4} dan E = {(1,2),(1,3),(2,4),(3,4)}, berapa |E|?', choices: ['2', '3', '4', '8'], answer: 2, explanation: 'Ada empat pasangan simpul di dalam himpunan E, sehingga |E| = 4.'},
    { difficulty: 'Mudah', q: 'Dua simpul disebut bertetangga (adjacent) jika …', choices: ['Memiliki label yang sama', 'Terhubung langsung oleh sebuah sisi', 'Berada pada sirkuit yang sama', 'Tidak memiliki sisi'], answer: 1, explanation: 'Ketetanggaan berarti dua simpul terhubung langsung oleh satu sisi.'},
    { difficulty: 'Sedang', q: 'Simpul yang tidak mempunyai satu pun sisi yang bersisian dengannya disebut …', choices: ['Simpul ujung', 'Simpul ganda', 'Simpul terpencil', 'Simpul akar'], answer: 2, explanation: 'Simpul terpencil (isolated vertex) memiliki derajat 0 dan tidak bertetangga dengan simpul lain.'},
    { difficulty: 'Sedang', q: 'Graf dengan E = ∅ tetapi V ≠ ∅ disebut …', choices: ['Graf kosong', 'Graf semu', 'Graf ganda', 'Pohon rentang'], answer: 0, explanation: 'Pada graf kosong, V tidak kosong tetapi himpunan sisinya merupakan himpunan kosong.'},
    { difficulty: 'Sedang', q: 'Jika d(1)=2, d(2)=3, d(3)=3, dan d(4)=2, berapakah jumlah seluruh derajat?', choices: ['4', '5', '8', '10'], answer: 2, explanation: '2 + 3 + 3 + 2 = 10. Untuk graf tak berarah, jumlah derajat juga sama dengan 2|E|.'},
    { difficulty: 'Sedang', q: 'Graf yang tidak mengandung loop maupun sisi ganda disebut …', choices: ['Graf sederhana', 'Graf semu', 'Graf tidak terhubung', 'Hutan'], answer: 0, explanation: 'Graf sederhana tidak mengandung loop dan tidak memiliki lebih dari satu sisi untuk pasangan simpul yang sama.'},
    { difficulty: 'Sulit', q: 'Pada graf G, sisi e=(Vj,Vk) dikatakan bersisian dengan …', choices: ['Semua simpul dalam graf', 'Hanya simpul yang berderajat nol', 'Simpul Vj dan Vk', 'Tidak ada simpul'], answer: 2, explanation: 'Sisi bersisian dengan kedua titik ujungnya, yaitu Vj dan Vk.'},
    { difficulty: 'Sulit', q: 'Hubungan langsung A-B dan B-A pada graf tak berarah biasanya dipandang sebagai …', choices: ['Dua sisi berbeda', 'Satu sisi yang sama', 'Sebuah loop', 'Graf kosong'], answer: 1, explanation: 'Pada graf tak berarah, urutan titik ujung tidak membedakan sisi: (A,B) dan (B,A) menyatakan hubungan yang sama.'},
    { difficulty: 'Sulit', q: 'Jika graf memiliki tujuh kota A–G dan hanya A-B, A-D, B-D, B-C, serta E-F yang terhubung, simpul G adalah …', choices: ['Simpul terpencil', 'Sisi ganda', 'Simpul bersisian', 'Sirkuit'], answer: 0, explanation: 'G tidak memiliki hubungan dengan kota mana pun, jadi derajatnya 0 dan ia merupakan simpul terpencil.'}
  ],
  tree: [
    { difficulty: 'Mudah', q: 'Pohon adalah graf tak berarah yang …', choices: ['Tidak terhubung dan memiliki loop', 'Terhubung dan tidak mengandung sirkuit', 'Selalu memiliki sisi ganda', 'Hanya memiliki satu simpul'], answer: 1, explanation: 'Definisi pada materi: pohon adalah graf tak berarah terhubung yang tidak mengandung sirkuit.'},
    { difficulty: 'Mudah', q: 'Sirkuit adalah path yang …', choices: ['Tidak memiliki sisi', 'Dimulai dan diakhiri pada titik yang sama', 'Selalu memiliki dua simpul', 'Tidak dapat dilalui'], answer: 1, explanation: 'Sirkuit berbentuk path dengan V₀ = Vₙ, sehingga titik awal dan akhirnya sama.'},
    { difficulty: 'Mudah', q: 'Hutan (forest) adalah …', choices: ['Satu sirkuit besar', 'Kumpulan pohon yang saling lepas', 'Graf lengkap', 'Pohon yang memiliki loop'], answer: 1, explanation: 'Hutan adalah graf tidak terhubung yang tidak mengandung sirkuit dan terdiri atas beberapa pohon yang saling lepas.'},
    { difficulty: 'Sedang', q: 'Sebuah pohon memiliki n = 8 simpul. Berapa banyak sisinya?', choices: ['6', '7', '8', '9'], answer: 1, explanation: 'Sifat pohon menyatakan m = n − 1, sehingga m = 8 − 1 = 7.'},
    { difficulty: 'Sedang', q: 'Apa yang terjadi jika satu sisi ditambahkan pada sebuah pohon?', choices: ['Graf pasti menjadi kosong', 'Terbentuk tepat satu sirkuit', 'Jumlah simpul berkurang', 'Semua sisi hilang'], answer: 1, explanation: 'Karena sudah ada satu lintasan unik antara kedua titik ujung, sisi tambahan menutup lintasan itu menjadi satu sirkuit.'},
    { difficulty: 'Sedang', q: 'Setiap sisi pada pohon disebut jembatan karena …', choices: ['Warnanya berbeda', 'Jika dihapus, graf terpecah menjadi dua komponen', 'Selalu membentuk loop', 'Memiliki dua label'], answer: 1, explanation: 'Jembatan adalah sisi yang bila dihapus menyebabkan graf terpecah menjadi dua komponen.'},
    { difficulty: 'Sedang', q: 'Pohon rentang diperoleh dari graf yang mengandung sirkuit dengan cara …', choices: ['Menghapus semua simpul', 'Memutuskan sisi-sisi pada sirkuit tanpa memutus keterhubungan', 'Menambah loop', 'Menggandakan semua sisi'], answer: 1, explanation: 'Spanning tree mempertahankan semua simpul, tetapi memutus sisi tertentu sehingga sirkuit hilang dan graf tetap terhubung.'},
    { difficulty: 'Sulit', q: 'Dalam pohon biner, simpul paling atas disebut …', choices: ['Edge', 'Root', 'Forest', 'Circuit'], answer: 1, explanation: 'Root adalah simpul paling atas yang menjadi awal struktur pohon berakar.'},
    { difficulty: 'Sulit', q: 'Pada ekspresi x/(y+z), operator + menjadi …', choices: ['Root', 'Leaf tanpa parent', 'Sisi', 'Himpunan V'], answer: 2, explanation: 'Untuk ekspresi x/(y+z), root adalah /, sedangkan + menjadi child kanan dari / dan memiliki child y serta z.'},
    { difficulty: 'Sulit', q: 'Graf terhubung dengan 6 simpul dan 6 sisi dapat menjadi pohon jika …', choices: ['Tidak ada syarat lain', 'Salah satu simpul dihapus', 'Satu sisi dihapus sehingga m menjadi n−1 dan sirkuit hilang', 'Ditambah satu sirkuit'], answer: 2, explanation: 'Pohon dengan 6 simpul harus memiliki 5 sisi. Jika graf awal terhubung dengan 6 sisi, perlu memutus satu sisi sirkuit.'}
  ]
};
let quizType = 'graph'; let quizIndex = 0; let quizSelected = null; let quizChecked = false; let quizScore = 0;
function setQuiz(type) { quizType = type; quizIndex = 0; quizSelected = null; quizChecked = false; quizScore = 0; $$('.quiz-tab').forEach(tab => tab.classList.toggle('active', tab.dataset.quiz === type)); $('#quizResult').hidden = true; $('#quizShell').hidden = false; renderQuiz(); renderHistory(); }
function renderQuiz() {
  const questions = quizData[quizType]; const item = questions[quizIndex]; if (!item) return;
  $('#quizLabel').textContent = `QUIZ ${quizType === 'graph' ? 'GRAF' : 'POHON'}`; $('#quizTitle').textContent = quizType === 'graph' ? 'Baca struktur, temukan relasi.' : 'Uji logika struktur hierarkis.'; $('#quizScore').textContent = `${quizScore} / ${questions.length}`; $('#quizCounter').textContent = `Soal ${quizIndex + 1} dari ${questions.length}`; $('#quizProgressBar').style.width = `${((quizIndex + 1) / questions.length) * 100}%`; $('#quizDifficulty').textContent = item.difficulty.toUpperCase(); $('#quizDifficulty').className = `difficulty-pill ${item.difficulty.toLowerCase()}`; $('#questionNumber').textContent = String(quizIndex + 1).padStart(2, '0'); $('#questionText').textContent = item.q;
  $('#quizOptions').innerHTML = item.choices.map((choice, index) => `<button class="quiz-option ${quizSelected === index ? 'selected' : ''}" data-option="${index}"><span class="option-letter">${String.fromCharCode(65 + index)}</span><span>${choice}</span></button>`).join('');
  $$('.quiz-option').forEach(button => button.addEventListener('click', () => { if (quizChecked) return; quizSelected = Number(button.dataset.option); $$('.quiz-option').forEach(option => option.classList.toggle('selected', option === button)); }));
  const feedback = $('#quizFeedback'); feedback.hidden = true; feedback.className = 'quiz-feedback'; $('#quizCheck').hidden = quizChecked; $('#quizNext').hidden = !quizChecked; $('#quizNext').textContent = quizIndex === questions.length - 1 ? 'Lihat hasil ' : 'Soal berikutnya '; $('#quizNext').innerHTML += '<span>→</span>';
}
function checkQuizAnswer() {
  if (quizSelected === null) { showToast('Pilih salah satu jawaban terlebih dahulu'); return; }
  const item = quizData[quizType][quizIndex]; quizChecked = true; const correct = quizSelected === item.answer; if (correct) quizScore++;
  $$('.quiz-option').forEach(option => { const index = Number(option.dataset.option); option.disabled = true; if (index === item.answer) option.classList.add('correct'); else if (index === quizSelected) option.classList.add('wrong'); });
  const feedback = $('#quizFeedback'); feedback.hidden = false; feedback.className = `quiz-feedback ${correct ? 'correct' : 'wrong'}`; feedback.innerHTML = `<b>${correct ? 'Benar.' : 'Belum tepat.'}</b> ${item.explanation}`; $('#quizScore').textContent = `${quizScore} / ${quizData[quizType].length}`; $('#quizCheck').hidden = true; $('#quizNext').hidden = false; $('#quizNext').innerHTML = `${quizIndex === quizData[quizType].length - 1 ? 'Lihat hasil' : 'Soal berikutnya'} <span>→</span>`;
}
function finishQuiz() { const total = quizData[quizType].length; progress.scores[quizType] = quizScore; progress.history.unshift({ type: quizType, score: quizScore, total, date: new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) }); progress.history = progress.history.slice(0, 8); saveProgress(); $('#quizShell').hidden = true; $('#quizResult').hidden = false; $('#resultScore').textContent = `${quizScore}/${total}`; $('#resultTitle').textContent = quizScore >= 8 ? 'Pemahamanmu kuat.' : quizScore >= 5 ? 'Peta konsep mulai terbentuk.' : 'Mari ulangi dengan ritme baru.'; $('#resultCopy').textContent = `Kamu menjawab ${quizScore} dari ${total} soal ${quizType === 'graph' ? 'Graf' : 'Pohon'} dengan benar. Baca kembali pembahasan untuk memperkuat koneksi antarkonsep.`; renderHistory(); updateProgressUI(); }
function renderHistory() { const list = $('#quizHistory'); if (!progress.history?.length) { list.innerHTML = '<div class="empty-history">Belum ada percobaan. Skor pertamamu akan muncul di sini.</div>'; return; } list.innerHTML = progress.history.map(item => `<div class="history-item"><div><span class="history-dot">${item.type === 'graph' ? '◌' : '⌁'}</span><div><b>Kuis ${item.type === 'graph' ? 'Graf' : 'Pohon'}</b><small>${item.date}</small></div></div><strong class="history-score">${item.score}/${item.total}</strong></div>`).join(''); }
function initQuiz() { $$('.quiz-tab').forEach(tab => tab.addEventListener('click', () => setQuiz(tab.dataset.quiz))); $('#quizCheck').addEventListener('click', checkQuizAnswer); $('#quizNext').addEventListener('click', () => { if (quizIndex === quizData[quizType].length - 1) finishQuiz(); else { quizIndex++; quizSelected = null; quizChecked = false; renderQuiz(); } }); $('#quizReset').addEventListener('click', () => setQuiz(quizType)); $('#resultRetry').addEventListener('click', () => setQuiz(quizType)); setQuiz('graph'); }

function activateLab(target) { $$('.lab-tab').forEach(tab => tab.classList.toggle('active', tab.dataset.target === target)); $$('.lab-panel').forEach(panel => panel.classList.toggle('active-lab-panel', panel.id === target)); }
function updateProgressUI() {
  const total = 14; const completed = Object.values(progress.completed || {}).filter(Boolean).length; const percent = Math.round((completed / total) * 100);
  $('#sideProgress').textContent = `${percent}%`; $('#sideProgressBar').style.width = `${percent}%`; $('#progressPercent').textContent = `${percent}%`; $('#completedCount').textContent = `${completed} / ${total}`; $('#graphScore').textContent = progress.scores.graph === null ? '—' : `${progress.scores.graph}/10`; $('#treeScore').textContent = progress.scores.tree === null ? '—' : `${progress.scores.tree}/10`;
  $('#progressRing').style.background = `conic-gradient(var(--cyan) ${percent * 3.6}deg, #eaf0f5 ${percent * 3.6}deg)`;
  const graphKeys = ['graf-definisi', 'graf-jenis', 'graf-terminologi', 'graf-representasi', 'graf-aplikasi', 'graf-contoh']; const treeKeys = ['pohon-definisi', 'pohon-hutan', 'pohon-sifat', 'pohon-rentang', 'pohon-biner', 'pohon-representasi', 'pohon-aplikasi', 'pohon-contoh']; const graphDone = graphKeys.filter(key => progress.completed[key]).length; const treeDone = treeKeys.filter(key => progress.completed[key]).length;
  $('#graphStatus').textContent = graphDone ? `${graphDone} / ${graphKeys.length} topik selesai` : 'Belum mulai'; $('#treeStatus').textContent = treeDone ? `${treeDone} / ${treeKeys.length} topik selesai` : 'Belum mulai';
  $$('.complete-button').forEach(button => { const done = Boolean(progress.completed[button.dataset.complete]); button.classList.toggle('done', done); button.innerHTML = done ? 'Selesai <span>✓</span>' : 'Tandai selesai <span>✓</span>'; });
}
function initProgressButtons() { $$('.complete-button').forEach(button => button.addEventListener('click', () => { const key = button.dataset.complete; progress.completed[key] = !progress.completed[key]; saveProgress(); showToast(progress.completed[key] ? 'Materi ditandai selesai' : 'Tanda selesai dibatalkan'); })); updateProgressUI(); }

document.addEventListener('DOMContentLoaded', () => { initNavigation(); initGraphEditors(); initTreeLab(); initBinary(); initQuiz(); initProgressButtons(); renderHistory(); updateProgressUI(); });
