import { describe, expect, it } from 'vitest'
import { roleTitles } from './roleTitles'

describe('roleTitles', () => {
  it('names the level first, then the roles, leaving out what is not a role', () => {
    expect(roleTitles(['ROLE_USER', 'ROLE_ADMIN', 'ROLE_SUPERADMIN', 'PERM_MEMBER_EDIT', 'ROLE_AUDITOR', 'ROLE_MEMBERSHIP_OFFICER', 'ROLE_ACCOUNTANT']))
      .toEqual(['Super administrator', 'Membership Officer', 'Accountant', 'Auditor'])
  })
  it('says Administrator for an administrator who is not a super administrator', () => {
    expect(roleTitles(['ROLE_USER', 'ROLE_ADMIN'])).toEqual(['Administrator'])
  })
  it('says Staff for someone with no role', () => {
    expect(roleTitles(['ROLE_USER', 'PERM_MEMBER_EDIT'])).toEqual(['Staff'])
  })
})
