import { PASSWORD_RULES } from '@rentflow/validation';

export function PasswordRules() {
  return (
    <ul className="list-inside list-disc">
      {PASSWORD_RULES.map((rule) => (
        <li key={rule}>{rule}</li>
      ))}
    </ul>
  );
}
