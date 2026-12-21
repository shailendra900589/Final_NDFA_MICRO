export function isAdminUser(user) {
  if (!user) return false;
  const roleId = String(user.roleId ?? user.Role_Id ?? '').trim();
  const grp = String(user.groupName ?? user.GroupName ?? '').trim();
  return roleId === '1' || grp === 'Administrator' || grp === 'Auditor' || grp === 'SuperAdministrator' || grp === 'Director';
}

export function pickInitialBranchId(user, branches = [], preferred = '') {
  const list = Array.isArray(branches) ? branches : [];
  const pref = String(preferred || '').trim();
  const findBranchId = (val) => list.some((b) => String(b.Branch_ID ?? b.branchId ?? '') === val);

  if (pref && pref !== 'All' && findBranchId(pref)) {
    return pref;
  }
  if (isAdminUser(user)) {
    return pref === 'All' ? 'All' : (pref || 'All');
  }
  const first = list[0];
  return first ? String(first.Branch_ID ?? first.branchId ?? '') : '';
}

export function pickInitialBranchName(user, branches = [], preferred = '') {
  const list = Array.isArray(branches) ? branches : [];
  const pref = String(preferred || '').trim();
  if (pref && pref !== 'All' && list.some((b) => String(b.Branch || b.branch || '').trim().toUpperCase() === pref.toUpperCase())) {
    return pref;
  }
  if (isAdminUser(user)) {
    return 'All';
  }
  const first = list[0];
  return first ? String(first.Branch ?? first.branch ?? '').trim() : '';
}
