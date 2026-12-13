import { menuUiActions } from './menu-ui-actions';

export function BundleWizard() {
  return (
    <section id="bundle-wizard" className="bundle-wizard-screen" style={{ display: 'none' }} aria-labelledby="bundle-wizard-title">
      <div className="bundle-wizard-page">
        <div className="bundle-wizard-head">
          <h1 id="bundle-wizard-title" tabIndex={-1} />
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => menuUiActions.closeBundleWizard()}
            id="bundle-wizard-close"
          />
        </div>
        <nav id="bundle-wizard-steps" className="bundle-wizard-steps" aria-label="" />
        <div id="bundle-wizard-body" className="bundle-wizard-body" />
        <div id="bundle-wizard-error" className="bundle-wizard-error" role="alert" />
        <div className="bundle-wizard-footer">
          <button
            type="button"
            className="btn btn-ghost"
            id="bundle-wizard-prev"
            onClick={() => menuUiActions.bundleWizardBack()}
          />
          <button
            type="button"
            className="btn btn-primary"
            id="bundle-wizard-next"
            onClick={() => menuUiActions.bundleWizardNext()}
          />
        </div>
      </div>
    </section>
  );
}
