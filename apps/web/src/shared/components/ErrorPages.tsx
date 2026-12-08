import { Box, Button, Typography } from '@mui/material';
import { Link as RouterLink, isRouteErrorResponse, useRouteError } from 'react-router-dom';

function Frame({ title, body }: { title: string; body: string }) {
  return (
    <Box className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center gap-3 px-4 text-center">
      <Typography variant="h2" color="primary">
        {title}
      </Typography>
      <Typography color="text.secondary">{body}</Typography>
      <Button component={RouterLink} to="/" variant="contained" sx={{ mt: 1 }}>
        Go to home
      </Button>
    </Box>
  );
}

export function NotFoundPage() {
  return <Frame title="Page not found" body="The page you are looking for does not exist or has moved." />;
}

export function RouteErrorPage() {
  const err = useRouteError();
  if (isRouteErrorResponse(err) && err.status === 404) return <NotFoundPage />;
  // A failed lazy chunk usually means a new version was deployed.
  const msg = err instanceof Error && /dynamically imported module|Loading chunk/i.test(err.message)
    ? 'A new version is available. Reload the page to continue.'
    : 'Something went wrong while loading this page.';
  return <Frame title="Sorry" body={msg} />;
}
