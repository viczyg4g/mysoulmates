import React from 'react';
import { LegalPage } from '../../components/LegalPage';
import { TERMS_OF_SERVICE } from '../../content/legal';

export const TermsPage: React.FC = () => {
  return <LegalPage doc={TERMS_OF_SERVICE} />;
};

export default TermsPage;
