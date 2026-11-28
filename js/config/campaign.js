/**
 * Campaign: missions run in order; objectives inside a mission run in order.
 * Objective types:
 *   dock      { station? }            dock at a station (any if omitted)
 *   kill      { count, sector? }      destroy hostile ships
 *   hire      {}                      hire a wingman
 *   encounter { kind, count, sector? } complete open-world encounters
 *   sector    { sector }              arrive in a sector
 *   assault   { sector, pos, name, fleet } scripted battle: fleet spawns when you approach
 */
export const MISSIONS = [
  {
    id: 'shakedown', title: 'Shakedown Cruise', reward: 500,
    brief: 'Admiral Hale: "Welcome aboard, Captain. Take her out, then bring her into Kepler Shipyards so the yard crews can certify your drydock access."',
    objectives: [{ type: 'dock', station: 'station:Kepler Shipyards', sector: 'kepler', text: 'Dock at Kepler Shipyards' }],
  },
  {
    id: 'pirates', title: 'Pirate Problem', reward: 1200,
    brief: '"Red Talon raiders are hitting our convoys in Kepler\'s Reach. Thin them out. Distress beacons and bounties will lead you to them."',
    objectives: [{ type: 'kill', count: 4, sector: 'kepler', text: 'Destroy Red Talon ships in Kepler\'s Reach' }],
  },
  {
    id: 'escort', title: 'Strength in Numbers', reward: 1500,
    brief: '"No captain fights alone out here. Hire an escort at any drydock, then answer a distress call."',
    objectives: [
      { type: 'hire', text: 'Hire a wingman at a drydock' },
      { type: 'encounter', kind: 'distress', count: 1, text: 'Rescue a freighter from a distress beacon' },
    ],
  },
  {
    id: 'cinders', title: 'Into the Cinders', reward: 1000,
    brief: '"Our scouts traced the raiders to the Cinder Belt. Jump in and make contact with Ashfall Outpost."',
    objectives: [
      { type: 'sector', sector: 'cinder', text: 'Jump to the Cinder Belt' },
      { type: 'dock', station: 'station:Ashfall Outpost', sector: 'cinder', text: 'Dock at Ashfall Outpost' },
    ],
  },
  {
    id: 'strike', title: 'Talon Strike Group', reward: 3000,
    brief: '"Ashfall spotted a Talon strike group staging in the Slag Ring. Break it before it moves on Kepler."',
    objectives: [{
      type: 'assault', sector: 'cinder', pos: [9000, 0, 6000], name: 'TALON STAGING AREA',
      fleet: [['destroyer', 2], ['corvette', 3]], text: 'Destroy the Talon strike group in the Slag Ring',
    }],
  },
  {
    id: 'halcyon', title: 'Halcyon Under Siege', reward: 3000,
    brief: '"Talon raiders are probing Halcyon Yards. Support the Aegis patrols there."',
    objectives: [
      { type: 'sector', sector: 'halcyon', text: 'Jump to Halcyon Yards' },
      { type: 'encounter', kind: 'skirmish', count: 2, sector: 'halcyon', text: 'Win faction skirmishes in Halcyon Yards' },
    ],
  },
  {
    id: 'storm', title: 'Storm Crown', reward: 10000,
    brief: '"We found their warlord. Kessa Vane holds court above the storms of Tempest Deep. End this."',
    objectives: [
      { type: 'sector', sector: 'tempest', text: 'Jump to Tempest Deep' },
      {
        type: 'assault', sector: 'tempest', pos: [2000, -1500, 4000], name: 'WARLORD FLAGSHIP',
        fleet: [['talonDreadnought', 1, { elite: true, name: 'KESSA VANE' }], ['destroyer', 2], ['corvette', 2]],
        text: 'Destroy Warlord Kessa Vane and her fleet',
      },
    ],
  },
];
