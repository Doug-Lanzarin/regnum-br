// Materiais de crafting na zona de guerra (fora das muralhas).
// Posições em % do mapa (public/wz-materiais/mapa.jpg): mapa do Audr, completado à direita
// (ilha a leste) pelo mapa antigo. Mapa antigo: REDO. O base.jpg fica em public/ só para quem
// ainda estiver com uma versão antiga do site em cache.

export const WZ_MAP_RATIO = 1639 / 1425

export const WZ_MATERIALS = [
  {
    id: 'carvao',
    name: 'Minério de carvão',
    game: 'Carbon ore',
    icon: './crafting/carbon-ore.png',
    color: '#c7d0dc',
    overlay: './wz-materiais/carvao.png',
    bbox: [6.44, 22.7, 93.147, 52.064],
    spots: [[86.84, 68.04], [91.25, 69.32], [98.34, 61.35], [23.96, 26.44], [39.93, 26.97], [54.79, 29.39], [7.79, 36.6], [17.21, 44.83], [24.69, 47.46], [14.96, 51.8], [17.72, 62.92], [44.47, 71.3], [75.34, 55.58]],
  },
  {
    id: 'nogueira',
    name: 'Tronco de nogueira',
    game: 'Hickory wood log',
    icon: './crafting/hickory-wood-log.png',
    color: '#ffb21a',
    overlay: './wz-materiais/nogueira.png',
    bbox: [21.73, 28.78, 30.797, 42.907],
    spots: [[32.63, 32.43], [29.58, 41.43], [43.63, 43.48], [25.56, 51.71], [48.5, 56.64], [25.61, 67.81]],
  },
  {
    id: 'seiva',
    name: 'Seiva de árvore',
    game: 'Tree sap',
    icon: './crafting/tree-sap.png',
    color: '#ff6fae',
    overlay: './wz-materiais/seiva.png',
    bbox: [2.67, 15.81, 94.832, 56.141],
    spots: [[91.4, 62.74], [11.28, 33.89], [38.4, 41.76], [4.23, 54.74], [53.75, 61.17], [32.02, 69.73], [46.96, 17.6]],
  },
  {
    id: 'ferro',
    name: 'Minério de ferro',
    game: 'Iron ore',
    icon: './crafting/mineral-de-ferro.png',
    color: '#ff7b3d',
    overlay: './wz-materiais/ferro.png',
    bbox: [16.09, 16.75, 44.976, 70.377],
    spots: [[27.13, 20.29], [19.43, 25.79], [59.82, 46.37], [47.27, 84.39]],
  },
  {
    id: 'titanio',
    name: 'Minério de titânio',
    game: 'Titanium ore',
    icon: './crafting/titanium-ore.png',
    color: '#36d9ff',
    overlay: './wz-materiais/titanio.png',
    bbox: [45.49, 35.93, 16.27, 25.531],
    spots: [[56.94, 38.46], [55.99, 42.03], [46.87, 38.97], [60.17, 60.12]],
  },
  {
    id: 'seda',
    name: 'Casulo de seda',
    game: 'Silk cocoon',
    icon: './crafting/casulo-de-seda.png',
    color: '#fff15a',
    overlay: './wz-materiais/seda.png',
    bbox: [7.08, 49.23, 37.364, 26.132],
    spots: [[8.69, 51.23], [41.55, 60.41], [36.58, 72.21]],
  },
  {
    id: 'algodao',
    name: 'Cápsulas de algodão',
    game: 'Cotton bolls',
    icon: './crafting/capsulas-de-algodao.png',
    color: '#ffffff',
    overlay: './wz-materiais/algodao.png',
    bbox: [3.42, 16.28, 48.578, 64.762],
    spots: [[5.93, 43.88], [49.45, 19.21], [49.5, 76.57]],
  },
  {
    id: 'linho',
    name: 'Fibra de linho',
    game: 'Flax bast',
    icon: './crafting/bastao-de-linho.png',
    color: '#47f28f',
    overlay: './wz-materiais/linho.png',
    bbox: [10.75, 16.15, 26.148, 30.476],
    spots: [[17.86, 39.21], [35.48, 17.6]],
  },
  {
    id: 'ossos',
    name: 'Bolsa de ossos',
    game: 'Bag of bones',
    icon: null,
    color: '#c08bff',
    overlay: './wz-materiais/ossos.png',
    bbox: [35.73, 4.38, 4.241, 4.344],
    spots: [[37.45, 6.22]],
  },
]

/** Só existem dentro dos reinos, não na zona de guerra */
export const WZ_ONLY_INSIDE = ['Minério de prata', 'Minério de cobre', 'Cobre e cassiterita', 'Tronco de pinho']

/** Fortes da zona de guerra (número oficial, nome, reino de origem, posição em %) */
export const WZ_FORTS = [{"n": 1, "name": "Imperia", "realm": "alsius", "at": [34.77, 6.08]}, {"n": 2, "name": "Aggersborg", "realm": "alsius", "at": [32.1, 36.23]}, {"n": 3, "name": "Trelleborg", "realm": "alsius", "at": [11.12, 40.37]}, {"n": 4, "name": null, "realm": "alsius", "at": [12.34, 27.54]}, {"n": 5, "name": "Menirah", "realm": "ignis", "at": [44.59, 20.79]}, {"n": 6, "name": "Samal", "realm": "ignis", "at": [50.23, 37.37]}, {"n": 7, "name": "Shaanarid", "realm": "ignis", "at": [70.98, 51.4]}, {"n": 8, "name": null, "realm": "ignis", "at": [59.76, 24.93]}, {"n": 9, "name": "Algaros", "realm": "syrtis", "at": [13.74, 52.87]}, {"n": 10, "name": "Herbred", "realm": "syrtis", "at": [34.77, 56.68]}, {"n": 11, "name": "Eferias", "realm": "syrtis", "at": [51.6, 90.8]}, {"n": 12, "name": null, "realm": "syrtis", "at": [24.66, 72.59]}]

/** Linhas das muralhas: reino → [[x1%, y1%], [x2%, y2%]] */
export const WZ_WALLS = {"alsius": [[0.21, 41.38], [20.72, 17.99]], "ignis": [[51.21, 7.67], [66.47, 38.47]], "syrtis": [[10.67, 65.18], [36.43, 78.82]]}
