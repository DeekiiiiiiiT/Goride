// The factory's website checker on the built site: node C:/Users/deeki/.dsh/factory/tools/check-website.mjs --config apps/nexus/site/website-check.config.mjs
export default {
  url: 'http://localhost:3050',
  liveUrl: 'https://roamnexus.app',
  project: '.',
  launch: { channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }, // without the graphics card each page takes minutes to draw
  pages: ['/', '/fleet', '/rides', '/driver', '/rush', '/rush-courier', '/plug', '/apps', '/business', '/about', '/help', '/privacy', '/terms'],
  mainButton: /find your app/i,
  stores: ['play'],
  oldLinks: [['/privacy#plug', '/privacy#plug'], ['/privacy#plug-partners', '/privacy#plug-partners'], ['/privacy#ttag-reader', '/privacy#ttag-reader']],
  never: [/trusted by/i, /\blimited\b(?! use requirements)/i, /dominion/i, /enterprise/i],
  // The moving knot loads after the words and their picture (plan, section 5)
  step: 350, // the top bar takes a quarter of a second to turn solid
  emailsAllowed: true, // Privacy and Terms must say how to reach us; the address is the public one on the store pages
  later: /\/(knot|models|strands|chunk)-[^/]*\.js|\.glb|\/draco\/|three/,
};
