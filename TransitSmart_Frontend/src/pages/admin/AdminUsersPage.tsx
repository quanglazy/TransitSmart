import { useEffect, useState } from 'react';
import { getUsersAdmin, deleteUserAdmin } from '@/services/api';
import { Button } from '@/components/ui/button';
import { ShieldCheck, Loader2, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getErrorMessage } from '@/utils/errorTranslator';

export default function AdminUsersPage() {
  const { t } = useTranslation();
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadUsers = async () => {
    try {
      setLoading(true);
      const data = await getUsersAdmin() as any;
      setUsers(data.users || []);
      setError(null);
    } catch (err: any) {
      setError(getErrorMessage(err, t, 'errors.failedToLoadUsers'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleDelete = async (id: string) => {
    if (!confirm(t('admin.users.confirmDelete'))) return;
    try {
      await deleteUserAdmin(id);
      setUsers((prev) => prev.filter((u) => u.id !== id));
    } catch (err: any) {
      setError(getErrorMessage(err, t, 'errors.failedToDeleteUser'));
    }
  };

  return (
    <div className="container mx-auto p-4 md:p-8 space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-navy flex items-center">
            <ShieldCheck className="mr-2 h-6 w-6 text-orange" />
            {t('admin.manageUsers')}
          </h1>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-100 shadow-sm">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-orange" />
          </div>
        ) : error ? (
          <p className="p-6 text-red-500">{error}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-gray-700 font-semibold border-b">
                <tr>
                  <th className="p-4">{t('admin.users.name')}</th>
                  <th className="p-4">{t('admin.users.email')}</th>
                  <th className="p-4 hidden md:table-cell">{t('admin.users.createdAt')}</th>
                  <th className="p-4 text-right">{t('admin.users.activity')}</th>
                  <th className="p-4 text-right">{t('admin.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {users.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-gray-500">
                      {t('admin.users.empty')}
                    </td>
                  </tr>
                ) : (
                  users.map((user) => (
                    <tr key={user.id} className="border-b last:border-0 hover:bg-gray-50">
                      <td className="p-4 font-medium text-navy">{user.name || '—'}</td>
                      <td className="p-4 text-gray-700">{user.email}</td>
                      <td className="p-4 hidden md:table-cell text-gray-500">
                        {user.created_at ? new Date(user.created_at).toLocaleString() : '—'}
                      </td>
                      <td className="p-4 text-right text-gray-600">
                        {t('admin.users.activitySummary', { favorites: user.savedRoutesCount || 0, history: user.historyCount || 0, reviews: user.reviewsCount || 0 })}
                      </td>
                      <td className="p-4 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-red-500 hover:bg-red-50"
                          onClick={() => handleDelete(user.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
