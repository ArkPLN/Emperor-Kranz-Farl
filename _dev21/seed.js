(() => {
  localStorage.clear();
  localStorage.setItem('ekf.effect-defs', JSON.stringify([
    { uid: 'd1', name: '瑞克领+10', code: 'EFF-R', months: 0, delayMonths: 0, trigger: { type: 'now' }, end: null, mods: [{ target: 'group:reikland', value: 10 }] },
    { uid: 'd2', name: '阿尔道夫+10', code: 'EFF-A', months: 0, delayMonths: 0, trigger: { type: 'now' }, end: null, mods: [{ target: 'group:altdorf', value: 10 }] },
    { uid: 'd3', name: '军队+10', code: 'EFF-M', months: 0, delayMonths: 0, trigger: { type: 'now' }, end: null, mods: [{ target: 'group:army', value: 10 }] }
  ]));
  return 'seeded';
})()
