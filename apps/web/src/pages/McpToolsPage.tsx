import McpAccess from '../components/McpAccess';
import ProfileSettingsLayout from '../components/ProfileSettingsLayout';

export default function McpToolsPage() {
  return <ProfileSettingsLayout title="MCP接入"><McpAccess /></ProfileSettingsLayout>;
}
