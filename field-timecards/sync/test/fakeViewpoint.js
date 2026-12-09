// A stand-in Viewpoint client for tests. All records are made up.
// It answers fetchRecords like a real client would, from memory, and makes no network calls.

export function fakeViewpointData() {
  return {
    PRDP: [
      { PRCo: 1, PRDept: '10', Description: 'Test Paving Crews' },
      { PRCo: 1, PRDept: '20 ', Description: 'Test Grading Crews' },
    ],
    PRCC: [
      { PRCo: 1, Craft: 'OPR', Class: '1', Description: 'Test Operator I' },
      { PRCo: 1, Craft: 'LAB', Class: '2', Description: 'Test Laborer II' },
    ],
    PREH: [
      { PRCo: 1, Employee: 9001, FirstName: 'Pat', LastName: 'Sample', Email: 'pat.sample@example.invalid', Phone: '555-0100', CellPhone: '', ActiveYN: 'Y', Craft: 'OPR', Class: '1', PRDept: '10' },
      { PRCo: 1, Employee: 9002, FirstName: 'Lee', LastName: 'Example', Email: '', Phone: '', CellPhone: '555-0101', ActiveYN: 'Y', Craft: 'LAB', Class: '2', PRDept: '20' },
      { PRCo: 1, Employee: 9003, FirstName: 'Sam', LastName: 'Placeholder', ActiveYN: 'N', Craft: 'LAB', Class: '2', PRDept: '20' },
    ],
    EMEM: [
      { EMCo: 1, Equipment: 'T-100  ', Description: 'Test Roller', Category: 'ROLL', Status: 'A', Type: 'E' },
      { EMCo: 1, Equipment: 'T-101', Description: 'Test Paver', Category: 'PAVE', Status: 'D', Type: 'E' },
      { EMCo: 1, Equipment: 'T-102', Description: 'Test Old Loader', Category: 'LOAD', Status: 'I', Type: 'E' },
      { EMCo: 1, Equipment: 'T-100-SCR', Description: 'Test Screed (component)', Category: 'PAVE', Status: 'A', Type: 'C' },
    ],
    APVM: [
      { VendorGroup: 1, Vendor: 50001, Name: 'Test Stone Supply', ActiveYN: 'Y' },
      { VendorGroup: 1, Vendor: 50002, Name: 'Test Trucking LLC', ActiveYN: 'Y' },
    ],
  };
}

export function fakeViewpointClient(data = fakeViewpointData()) {
  const calls = [];
  return {
    calls,
    data,
    async fetchRecords(resource, params) {
      calls.push({ resource, params });
      const co = String(params.company ?? params.vendorGroup);
      const of = (r) => String(r.PRCo ?? r.EMCo ?? r.VendorGroup);
      return structuredClone((data[resource] || []).filter((r) => of(r) === co));
    },
  };
}
