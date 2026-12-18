export default function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="ui-empty">
      {Icon && (
        <div className="ui-empty-icon" aria-hidden="true">
          <Icon size={20} strokeWidth={1.8} />
        </div>
      )}
      <div className="ui-empty-title">{title}</div>
      {description && <div className="ui-empty-desc">{description}</div>}
      {action && <div style={{ marginTop: 8 }}>{action}</div>}
    </div>
  );
}
