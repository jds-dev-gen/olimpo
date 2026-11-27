'use strict';
/*
 * Cores ambiente dos espaços: as três luzes do fundo e a cor de destaque.
 * Usado pela interface e pela barra flutuante. "oceano" é o azul original.
 */
(() => {
  const P = {
    oceano:   { nome: 'Oceano',   luzes: [[32, 128, 170], [88, 82, 170], [40, 140, 110]],  acento: [124, 200, 245], claro: '#b6e2fb' },
    lavanda:  { nome: 'Lavanda',  luzes: [[110, 80, 190], [170, 90, 180], [70, 100, 190]],  acento: [185, 163, 247], claro: '#ddd2fb' },
    aurora:   { nome: 'Aurora',   luzes: [[30, 150, 120], [30, 110, 150], [110, 180, 80]],  acento: [127, 224, 181], claro: '#c2f2dc' },
    floresta: { nome: 'Floresta', luzes: [[40, 110, 60], [90, 120, 40], [30, 100, 100]],    acento: [159, 213, 138], claro: '#cfeac4' },
    poente:   { nome: 'Poente',   luzes: [[200, 90, 60], [170, 60, 120], [220, 150, 60]],   acento: [245, 169, 124], claro: '#fbd3b6' },
    rubi:     { nome: 'Rubi',     luzes: [[170, 40, 70], [120, 40, 140], [200, 90, 60]],    acento: [245, 138, 160], claro: '#fbc6d1' },
    areia:    { nome: 'Areia',    luzes: [[170, 130, 70], [140, 100, 60], [110, 120, 90]],  acento: [230, 201, 138], claro: '#f3e4c4' },
    grafite:  { nome: 'Grafite',  luzes: [[90, 100, 115], [70, 75, 90], [110, 110, 120]],   acento: [201, 210, 222], claro: '#e6ebf1' }
  };
  const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
  function aplicarCor(id) {
    const p = P[id] || P.oceano;
    const r = document.documentElement.style;
    const [a, b, c] = p.luzes;
    r.setProperty('--luz1', `rgba(${a},.5)`);
    r.setProperty('--luz1b', `rgba(${a.map(v => Math.round(v * 0.62))},.2)`);
    r.setProperty('--luz2', `rgba(${b},.4)`);
    r.setProperty('--luz3', `rgba(${c},.3)`);
    r.setProperty('--acento', hex(p.acento));
    r.setProperty('--acento-rgb', p.acento.join(','));
    r.setProperty('--acento-claro', p.claro);
  }
  window.O = window.O || {};
  window.O.CORES = P;
  window.O.corHex = id => hex((P[id] || P.oceano).acento);
  window.O.aplicarCor = aplicarCor;
})();
