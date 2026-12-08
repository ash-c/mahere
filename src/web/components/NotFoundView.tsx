import { Box, Heading, Link as ChakraLink, Text, VStack } from '@chakra-ui/react';
import { Link } from '@tanstack/react-router';

export const NotFoundView = () => (
  <Box maxW="2xl" mx="auto" py={16} px={6}>
    <VStack align="start" gap={4}>
      <Heading as="h1" size="2xl">
        Page not found
      </Heading>
      <Text color="fg.muted">The page you are looking for does not exist.</Text>
      <ChakraLink asChild color="brand.600" fontWeight="medium">
        <Link to="/">Back to home</Link>
      </ChakraLink>
    </VStack>
  </Box>
);
