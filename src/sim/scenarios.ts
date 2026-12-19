import type { ScenarioConfig, ScenarioId } from './types';

export const SCENARIOS: Record<ScenarioId, ScenarioConfig> = {
  heist_extract: {
    id: 'heist_extract',
    name: 'HEIST & EXTRACT',
    subtitle: 'Breach Vault • Grab Bag • Hot Pursuit Chain',
    description:
      'Infiltrate the modular compound, breach the vault choke point, secure the Vault Bag, survive alarm heat escalation, and extract via the Getaway Van into Hot Pursuit.',
    minSquadsPerFaction: 1,
    maxSquadsPerFaction: 3,
    defaultSquadsPerFaction: 1,
    squadSize: 3,
    roundTimeSeconds: 180,
    objectiveType: 'vault_bag',
    chainsIntoHotPursuit: true,
    attackerFactionDefault: 'outlaw',
  },
  vip_escort: {
    id: 'vip_escort',
    name: 'VIP ESCORT',
    subtitle: 'Secure HVT • Clear Corridor • Extract',
    description:
      'Locate the Normie/VIP inside the interior strongroom, establish crossfire security, and escort them safely to the Extraction Bay while hostiles attempt interception.',
    minSquadsPerFaction: 2,
    maxSquadsPerFaction: 3,
    defaultSquadsPerFaction: 2,
    squadSize: 3,
    roundTimeSeconds: 240,
    objectiveType: 'vip_extract',
    chainsIntoHotPursuit: true,
    attackerFactionDefault: 'order',
  },
  tactical_raid: {
    id: 'tactical_raid',
    name: 'TACTICAL RAID',
    subtitle: 'Multi-Entry CQB • Eliminate Hostiles',
    description:
      'High-lethality room-clearing operation. Coordinate synchronized Go-Code breaches on Main Entry and Side Service doors to neutralize all defending hostiles.',
    minSquadsPerFaction: 1,
    maxSquadsPerFaction: 2,
    defaultSquadsPerFaction: 2,
    squadSize: 3,
    roundTimeSeconds: 150,
    objectiveType: 'eliminate_hostiles',
    chainsIntoHotPursuit: false,
    attackerFactionDefault: 'order',
  },
  hot_pursuit: {
    id: 'hot_pursuit',
    name: 'HOT PURSUIT',
    subtitle: 'Driver/Gunner Chase • Evade Interceptors',
    description:
      'High-heat getaway pursuit around the outer city loop. Swap between Driver and Gunner (V), fend off Order interceptor cruisers, and reach the SW Highway Escape Exit.',
    minSquadsPerFaction: 1,
    maxSquadsPerFaction: 6,
    defaultSquadsPerFaction: 4,
    squadSize: 2,
    roundTimeSeconds: 300,
    objectiveType: 'vehicle_escape',
    chainsIntoHotPursuit: true,
    attackerFactionDefault: 'outlaw',
  },
  hostage_rescue: {
    id: 'hostage_rescue',
    name: 'HOSTAGE RESCUE',
    subtitle: 'Escort Hostages [E] • Protect Civilians • Extract',
    description:
      'Rats hold 3 Normie hostages inside the compound. Enforcers press [E] near hostages to escort them to the Extraction Bay; Rats win on timer expiry or by extracting the Vault Bag.',
    minSquadsPerFaction: 1,
    maxSquadsPerFaction: 3,
    defaultSquadsPerFaction: 1,
    squadSize: 3,
    roundTimeSeconds: 210,
    objectiveType: 'hostage_rescue',
    chainsIntoHotPursuit: false,
    attackerFactionDefault: 'order',
  },
};

export const SCENARIO_LIST: ScenarioConfig[] = Object.values(SCENARIOS);

export function getScenario(id: ScenarioId): ScenarioConfig {
  return SCENARIOS[id];
}
