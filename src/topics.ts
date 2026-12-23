// Each topic has its own three colours: pale for dry land, deep for the water, and a bright one
// in between for the swell behind each wave.
export interface Colours { pale: string; mid: string; deep: string }
export interface Topic extends Colours { name: string; icon: string }

export const TOPICS: Record<string, Topic> = {
  music: { name: 'Music', icon: 'guitar', pale: '#FFC7D9', mid: '#F27BA3', deep: '#7A0F45' },
  history: { name: 'History', icon: 'amphora', pale: '#EDE4A8', mid: '#C9B844', deep: '#474308' },
  disney: { name: 'Disney', icon: 'castle', pale: '#CFDBFF', mid: '#86A2FF', deep: '#1F2FA8' },
  marvel: { name: 'Marvel', icon: 'collision', pale: '#FFCDBD', mid: '#FF8365', deep: '#A8101C' },
  screen: { name: 'Film & TV', icon: 'popcorn', pale: '#E6D6F7', mid: '#B78CE6', deep: '#4A1D78' },
  egyptian: { name: 'Egyptian culture', icon: 'palm-tree', pale: '#FFE2A8', mid: '#E7A63F', deep: '#744315' },
  science: { name: 'Science & nature', icon: 'ringed-planet', pale: '#B9ECEB', mid: '#46BCBA', deep: '#04515F' },
  world: { name: 'Around the world', icon: 'globe-showing-europe-africa', pale: '#CDEBC9', mid: '#74C681', deep: '#0B5138' },
  food: { name: 'Food & drink', icon: 'croissant', pale: '#FFD3A3', mid: '#F7A04D', deep: '#8A3300' },
};

export const HOME: Colours = { pale: '#BFE9E4', mid: '#5CC2C6', deep: '#0E1B3D' };

/** Topics added straight to the database still get a name and colours. */
export const topicOf = (id: string): Topic => TOPICS[id] ?? {
  ...HOME,
  name: id.charAt(0).toUpperCase() + id.slice(1),
  icon: 'crown',
};

export const CREATURES: Record<string, string> = {
  otter: 'Otter', crab: 'Crab', 'spouting-whale': 'Whale', duck: 'Duck', turtle: 'Turtle', penguin: 'Penguin',
  seal: 'Seal', 'tropical-fish': 'Tropical fish', jellyfish: 'Jellyfish', frog: 'Frog', dolphin: 'Dolphin',
  lobster: 'Lobster', shark: 'Shark', flamingo: 'Flamingo', snail: 'Snail', blowfish: 'Blowfish',
  hippopotamus: 'Hippo', squid: 'Squid', swan: 'Swan', beaver: 'Beaver', shrimp: 'Shrimp', goose: 'Goose',
  crocodile: 'Crocodile', fish: 'Fish',
};
