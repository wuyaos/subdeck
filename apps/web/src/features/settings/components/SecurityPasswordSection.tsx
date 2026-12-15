import { useMutation } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/api/client';
import { Button, Card, FieldLabel, Input } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';

export function SecurityPasswordSection() {
  const toast = useToast();

  // Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const changePasswordMutation = useMutation({
    mutationFn: () => {
      if (newPassword.length < 10) throw new Error('新密码至少需要 10 位字符');
      if (newPassword !== confirmNewPassword) throw new Error('两次输入的新密码不一致');
      return api.changePassword({ currentPassword, newPassword });
    },
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      toast.success('管理员密码已更新', '其他设备旧会话已失效');
    },
    onError: (err) => toast.error('修改密码失败', err instanceof Error ? err.message : undefined),
  });

  return (
    <Card className="space-y-4 p-5">
      <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">管理员密码安全</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          changePasswordMutation.mutate();
        }}
        className="space-y-3"
      >
        <FieldLabel label="当前密码">
          <Input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
        </FieldLabel>
        <FieldLabel label="新密码" hint="至少 10 位">
          <Input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
        </FieldLabel>
        <FieldLabel label="确认新密码">
          <Input
            type="password"
            value={confirmNewPassword}
            onChange={(e) => setConfirmNewPassword(e.target.value)}
            required
          />
        </FieldLabel>
        <div className="flex justify-end pt-2">
          <Button
            type="submit"
            size="sm"
            variant="primary"
            loading={changePasswordMutation.isPending}
          >
            <KeyRound className="h-3.5 w-3.5" /> 更新密码
          </Button>
        </div>
      </form>
    </Card>
  );
}
