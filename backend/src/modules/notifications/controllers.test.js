const { getNotifications, markAsRead, markAllAsRead } = require('./controllers');

const query = ({ data = null, count = null, error = null } = {}) => {
  const value = { data, count, error };
  const builder = {};
  for (const method of ['select', 'eq', 'order', 'limit', 'maybeSingle']) builder[method] = jest.fn().mockReturnValue(builder);
  builder.then = resolve => Promise.resolve(value).then(resolve);
  return builder;
};

describe('notification API controllers', () => {
  test('returns persisted notifications and server unread count', async () => {
    const client = { from: jest.fn()
      .mockReturnValueOnce(query({ data: [{ id: 'n1', read: false }] }))
      .mockReturnValueOnce(query({ count: 1 })) };
    const res = { json: jest.fn() };
    await getNotifications({ user: { id: 'u1' }, supabase: client }, res, jest.fn());
    expect(res.json).toHaveBeenCalledWith({ success: true, data: [{ id: 'n1', read: false }], unreadCount: 1 });
  });

  test('scopes read mutations to the authenticated user', async () => {
    const updateBuilder = query({ data: { id: 'n1', read: true } });
    updateBuilder.update = jest.fn().mockReturnValue(updateBuilder);
    const client = { from: jest.fn().mockReturnValue(updateBuilder) };
    const res = { json: jest.fn() };
    await markAsRead({ user: { id: 'u1' }, params: { id: 'n1' }, supabase: client }, res, jest.fn());
    expect(updateBuilder.eq).toHaveBeenCalledWith('user_id', 'u1');
  });

  test('scopes mark-all to the authenticated user', async () => {
    const updateBuilder = query({ error: null });
    updateBuilder.update = jest.fn().mockReturnValue(updateBuilder);
    const client = { from: jest.fn().mockReturnValue(updateBuilder) };
    const res = { json: jest.fn() };
    await markAllAsRead({ user: { id: 'u1' }, supabase: client }, res, jest.fn());
    expect(updateBuilder.eq).toHaveBeenCalledWith('user_id', 'u1');
    expect(res.json).toHaveBeenCalledWith({ success: true, message: 'All notifications marked as read' });
  });
});
