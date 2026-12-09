/**
 * Fictional Vesh job for local screenshots and the mock provider.
 * Not a customer. Production ignores ASSISTANT_FIXTURE.
 */

import { ASSISTANT_VESH_WORKSPACE_ID } from "./scope";
import type { AssistantCorpus } from "./types";

export const FIXTURE_JOB_REF = "EST-DEMO-0001";

const NBN_EXCLUSION = "NBN lead-in, pit, and carrier network-boundary work";

export function fixtureCorpus(): AssistantCorpus {
  const scope = {
    inclusions: [{ heading: "Level 2", lines: ["14 × Double GPO"] }],
    exclusions: [NBN_EXCLUSION, "Making good, patching, plastering, and painting"],
    assumptions: ["Work is in ordinary weekday hours."],
    compliance: "All electrical work will be carried out in accordance with AS/NZS 3000.",
    clarifications: [],
  };
  const gpos = {
    id: 1,
    symbol: "GPO",
    qty: 14,
    desc: "Double GPO",
    rateCode: "DGPO",
    conf: 0.96,
    x: 10,
    y: 20,
    unitPrice: 86.4,
    status: "confirmed",
    room: "Level 2",
    group: "gpo",
  };
  const level1 = { ...gpos, id: 2, qty: 6, room: "Level 1" };
  const base = [gpos, level1];
  const revised = [
    ...base,
    {
      id: 3,
      symbol: "LT",
      qty: 8,
      desc: "LED downlight",
      rateCode: "DL90",
      conf: 0.9,
      x: 30,
      y: 40,
      unitPrice: 65,
      status: "confirmed",
      room: "Level 2",
      group: "downlight",
    },
  ];
  return {
    workspaceId: ASSISTANT_VESH_WORKSPACE_ID,
    estimates: [{
      tenant_id: ASSISTANT_VESH_WORKSPACE_ID,
      id: "est-demo-1",
      reference: FIXTURE_JOB_REF,
      ref: FIXTURE_JOB_REF,
      client: "Harbour & Co",
      project_name: "Northbridge Apartments",
      subtotal: 35000,
      margin_pct: 15,
      value: 48200,
      status: "approved",
      approval_status: "approved",
      scope_of_works: scope,
    }],
    scans: [
      {
        tenant_id: ASSISTANT_VESH_WORKSPACE_ID,
        id: "scan-demo-1",
        estimate_ref: FIXTURE_JOB_REF,
        file_name: "Northbridge Apartments electrical.pdf",
        client: "Harbour & Co",
        started_at: "2026-11-01T00:00:00.000Z",
        detected_items: base,
      },
      {
        tenant_id: ASSISTANT_VESH_WORKSPACE_ID,
        id: "scan-demo-2",
        estimate_ref: FIXTURE_JOB_REF,
        file_name: "Northbridge Apartments electrical.pdf",
        client: "Harbour & Co",
        started_at: "2026-11-20T00:00:00.000Z",
        detected_items: revised,
      },
    ],
    rates: [
      { tenant_id: ASSISTANT_VESH_WORKSPACE_ID, code: "DGPO", description: "Double GPO", category: "Power", unit: "ea", rate: 86.4, labour: 42 },
      { tenant_id: ASSISTANT_VESH_WORKSPACE_ID, code: "SGPO", description: "Single GPO", category: "Power", unit: "ea", rate: 64, labour: 38 },
      { tenant_id: ASSISTANT_VESH_WORKSPACE_ID, code: "DL90", description: "90mm LED downlight", category: "Lighting", unit: "ea", rate: 65, labour: 28 },
    ],
    variations: [],
  };
}
