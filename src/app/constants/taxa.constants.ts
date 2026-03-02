import ukTaxa from "../../assets/data/uk_taxon.json";

export const TAXON_IDS = [
  47178, // Fish
  48220, 57774, 50863, // Seaweed (Brown, Red, Green Algae)
  47115, // Molluscs
  85493, // Crustaceans
  47797, // Sea Anemones
  47491, // Segmented Worms
  47549, // Echinoderms
  130868, // Tunicates
  48824 // Sponges
];

export const CATEGORIES = [
  { taxonIds: [47178], name: 'Fish', img: 'taxonomy-fish.svg', slug: 'fish', idList: ukTaxa.fish },
  { taxonIds: [47115], name: 'Snails', img: 'taxonomy-snail.svg', slug: 'snails', idList: ukTaxa['snail/octopus'] },
  { taxonIds: [47549], name: 'Star Fish', img: 'taxonomy-starfish.svg', slug: 'star-fish', idList: ukTaxa.starfish },
  { taxonIds: [47115], name: 'Octopus', img: 'taxonomy-octopus.svg', slug: 'octopus', idList: ukTaxa['snail/octopus'] },
  { taxonIds: [85493], name: 'Crab', img: 'taxonomy-crab.svg', slug: 'crab', idList:  ukTaxa['crab/shrimp/prawn'] },
  { taxonIds: [85493], name: 'Shrimp / Prawn', img: 'taxonomy-shrimp-prawn.svg', slug: 'shrimp-prawn', idList:  ukTaxa['crab/shrimp/prawn'] },
  { taxonIds: [47491], name: 'Worm', img: 'taxonomy-worm.svg', slug: 'worm', idList: ukTaxa.worm },
  { taxonIds: [47797], name: 'Anemones', img: 'taxonomy-sea-anemones.svg', slug: 'anemones', idList: ukTaxa['anenome'] },
  { taxonIds: [47549], name: 'Urchin', img: 'taxonomy-urchin.svg', slug: 'urchin', idList: ukTaxa.urchin },
  { taxonIds: [48824], name: 'Sea Sponge', img: 'taxonomy-sea-sponge.svg', slug: 'sea-sponge', idList: ukTaxa['sea sponge'] },
  { taxonIds: [130868], name: 'Sea Squirt', img: 'taxonomy-sea-squirt.svg', slug: 'sea-squirt', idList: ukTaxa['sea squirt'] },
  { taxonIds: [48220, 57774, 50863], name: 'Seaweed', img: 'taxonomy-seaweed.svg', slug: 'seaweed', idList:  ukTaxa.seaweed } // Multi-ID category
]

export const GUIDE_TAXON_IDS: number[] = ukTaxa.all;