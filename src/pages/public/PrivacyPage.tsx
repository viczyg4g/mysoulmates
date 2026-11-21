import React from 'react';
import { LegalPage } from '../../components/LegalPage';
import { PRIVACY_POLICY } from '../../content/legal';

export const PrivacyPage: React.FC = () => {
  return <LegalPage doc={PRIVACY_POLICY} />;
};

export default PrivacyPage;
