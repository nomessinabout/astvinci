# Use the official Nginx image as the base
FROM nginx:alpine

# Copy all static files and directories (including datasets/) to the Nginx html directory
# The .dockerignore file ensures we don't copy .git or other unnecessary files
COPY . /usr/share/nginx/html/

# Expose port 80 to the outside world
EXPOSE 80

# The default command to start Nginx is already inherited from the base image
