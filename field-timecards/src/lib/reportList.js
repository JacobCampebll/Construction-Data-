// Report groups for the Reports page picker and the sidebar tree.
// [key, label, officeOnly]
export const REPORTS = [
  ['Time cards', [
    ['status', 'Time card status (schedule vs cards)', true],
    ['history', 'Time card history'],
    ['signatures', 'Signatures (crew sign-off)'],
    ['daily', 'Daily report PDF'],
  ]],
  ['Jobs', [
    ['job', 'Job summary'],
    ['end', 'End of job review'],
    ['cc', 'Cost code progress'],
    ['ccdetail', 'Cost code detail'],
    ['production', 'Production analysis'],
    ['tag', 'By tag'],
  ]],
  ['Hours', [
    ['emp', 'Weekly employee hours'],
    ['eq', 'Weekly equipment hours'],
    ['empdetail', 'Employee detail'],
    ['eqdetail', 'Equipment detail'],
  ]],
  ['Materials', [
    ['matsubs', 'Materials & subs'],
  ]],
  ['Cost (office only)', [
    ['cost', 'Job cost detail', true],
    ['unitcost', 'Cost per unit by cost code', true],
  ]],
];
