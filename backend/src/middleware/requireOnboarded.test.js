const { requireOnboarded } = require('./requireOnboarded');

describe('onboarding authorization', () => {
  test('blocks incomplete non-admin accounts', () => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    requireOnboarded({ user: { role: 'creator', isOnboarded: false } }, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
  test('allows completed accounts and admins', () => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    requireOnboarded({ user: { role: 'creator', isOnboarded: true } }, res, next);
    requireOnboarded({ user: { role: 'admin', isOnboarded: false } }, res, next);
    expect(next).toHaveBeenCalledTimes(2);
  });
});
