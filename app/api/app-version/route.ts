import { WEB_BUILD, ANDROID_RELEASE } from '@/lib/release';
export function GET() {
  return Response.json({ webBuild: WEB_BUILD, android: ANDROID_RELEASE }, {
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}
